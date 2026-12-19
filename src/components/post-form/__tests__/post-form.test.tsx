import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostForm, { LinkTypePreviewer } from '../post-form';
import { OEKAKI_NO_UPLOAD_WARNING_TEXT } from '../../../lib/oekaki/oekaki-copy';
import { POST_OPTIONS_VALIDATION_DELAY_MS } from '../../../lib/utils/post-options-utils';
import usePendingPostNavigationStore from '../../../stores/use-pending-post-navigation-store';
import usePendingUploadPostStore from '../../../stores/use-pending-upload-post-store';
import usePostFormDraftsStore from '../../../stores/use-post-form-drafts-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: {
    author: { address: 'alice.bso', displayName: 'Alice' },
    subscriptions: ['music-posting.bso'],
  } as { author?: { address?: string; displayName?: string }; id?: string; subscriptions?: string[] },
  accountComment: undefined as { communityAddress?: string } | undefined,
  bestAvailableYouTubeThumbnailMock: undefined as undefined | ((link: string) => Promise<string | undefined>),
  accountCommunityAddresses: ['mod.bso'] as string[],
  comments: {} as Record<string, { commentModeration?: { archived?: boolean }; deleted?: boolean; locked?: boolean; postCid?: string; removed?: boolean }>,
  directories: [
    { address: 'music-posting.bso', features: {}, title: '/mu/ - Music' },
    { address: 'mod.bso', features: {}, title: '/mod/ - Moderation' },
  ] as Array<{ address: string; directoryCode?: string; features?: Record<string, unknown>; title?: string }>,
  directoryListsByCode: {} as Record<
    string,
    {
      boards: Array<{ address: string; features?: Record<string, unknown>; publicKey?: string }>;
      directoryCode: string;
      features?: Record<string, unknown>;
      title?: string;
    }
  >,
  editedComment: undefined as { commentModeration?: { archived?: boolean }; deleted?: boolean; locked?: boolean; postCid?: string; removed?: boolean } | undefined,
  gifFrameStatus: 'idle' as 'idle' | 'ready',
  analyticsMock: vi.fn(),
  chooseFileMock: vi.fn(),
  chooseFilesMock: vi.fn(),
  confirmPostingAnonymityMock: vi.fn(() => true),
  uploadAttachmentMock: vi.fn(),
  precheckMock: vi.fn(),
  precheckHookOptions: undefined as { communityAddress?: string } | undefined,
  isOffline: false,
  isOnlineStatusLoading: false,
  uploadPhase: null as 'uploading' | 'checking' | null,
  isResolvingExternalQuotes: false,
  mediaHostingRuntime: 'web' as 'web' | 'android' | 'electron',
  mediaLinkLoadMock: vi.fn<(link: string) => Promise<boolean>>(),
  navigateMock: vi.fn(),
  onAbandonPost: undefined as undefined | (() => void),
  onDuplicateMediaRejected: undefined as undefined | ((error: string) => void),
  onPublishAccepted: undefined as undefined | (() => void),
  onPublishError: undefined as undefined | ((error: Error) => void),
  onPendingPost: undefined as undefined | ((accountCommentIndex: number, pendingPost: Record<string, unknown>) => void),
  offlineTitle: 'offline board',
  postIndex: undefined as number | undefined,
  publishedPostOptions: undefined as Record<string, unknown> | undefined,
  publishPostOptions: {} as Record<string, unknown>,
  publishPostMock: vi.fn(),
  publishReplyMock: vi.fn(),
  publishReplyError: null as string | null,
  publishReplyStateMessage: null as string | null,
  replyIndex: undefined as number | undefined,
  resetPublishPostOptionsMock: vi.fn(),
  resetPublishReplyOptionsMock: vi.fn(),
  resolvedCommunityAddress: undefined as string | undefined,
  rolesByCommunity: {} as Record<string, Record<string, { role?: string }>>,
  setAccountMock: vi.fn(),
  setPublishPostOptionsMock: vi.fn(),
  setPublishReplyOptionsMock: vi.fn(),
  showLinkField: false,
  showUploadControls: true,
  communities: {
    'music-posting.bso': { address: 'music-posting.bso' },
  } as Record<string, unknown>,
  uploadMode: 'always',
}));

vi.mock('../../../lib/analytics', () => ({ trackPostingEvent: (...args: unknown[]) => testState.analyticsMock(...args) }));

vi.mock('react-i18next', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    Trans: ({ i18nKey, components }: { components?: Record<string, React.ReactElement>; i18nKey: string }) => {
      if (i18nKey === 'post_form_rules_faq_prompt') {
        return React.createElement(
          React.Fragment,
          {},
          'Please read the ',
          components?.rules ? React.cloneElement(components.rules, {}, 'Rules') : 'Rules',
          ' and ',
          components?.faq ? React.cloneElement(components.faq, {}, 'FAQ') : 'FAQ',
          ' before posting.',
        );
      }
      return i18nKey;
    },
    useTranslation: () => ({
      t: (key: string, options?: Record<string, unknown>) => {
        if (key === 'choose_one') return 'Choose one:';
        if (key === 'post_form_code_tags_prompt') return 'You may highlight syntax and preserve whitespace by using [code] tags.';
        if (typeof options?.count !== 'undefined') return `${key}:${options.count}`;
        if (options?.host) return `${key}:${options.host}`;
        return options?.domain ? `${key}:${options.domain}` : key;
      },
    }),
  };
});

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => testState.navigateMock,
  };
});

vi.mock('../../../lib/utils/media-link-validation-utils', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/utils/media-link-validation-utils')>('../../../lib/utils/media-link-validation-utils');
  return {
    ...actual,
    canLoadMediaLinkInBrowser: (link: string) => testState.mediaLinkLoadMock(link),
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  setAccount: (account: unknown) => testState.setAccountMock(account),
  useAccount: () => testState.account,
  useAccountComment: () => testState.accountComment,
  useCommunity: (options?: { community?: { name?: string; publicKey?: string } }) => {
    const communityKey = options?.community?.name ?? options?.community?.publicKey;
    return communityKey ? testState.communities[communityKey] : undefined;
  },
  useEditedComment: () => ({ editedComment: testState.editedComment }),
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities', () => ({
  default: (selector: (state: { communities: typeof testState.communities }) => unknown) => selector({ communities: testState.communities }),
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities-pages', () => ({
  default: (selector: (state: { comments: typeof testState.comments }) => unknown) => selector({ comments: testState.comments }),
}));

vi.mock('../../../hooks/use-account-community-addresses', () => ({
  useAccountCommunityAddresses: () => testState.accountCommunityAddresses,
}));

vi.mock('../../../hooks/use-directories', () => ({
  findDirectoryByAddress: (directories: typeof testState.directories, address: string | undefined) => directories.find((entry) => entry.address === address),
  useDirectories: () => testState.directories,
  useDirectoryByAddress: (address: string | undefined) => testState.directories.find((entry) => entry.address === address),
  normalizeBoardAddress: (address: string) => address.replace(/\.(bso|eth)$/, ''),
}));

vi.mock('../../../hooks/use-directory-entry', async () => {
  const actual = await vi.importActual<typeof import('../../../hooks/use-directory-entry')>('../../../hooks/use-directory-entry');
  return {
    ...actual,
    useDirectoryEntry: (address: string | undefined, directoryCodeHint?: string) => {
      const list =
        testState.directoryListsByCode[directoryCodeHint ?? ''] ??
        Object.values(testState.directoryListsByCode).find((candidate) => candidate.boards.some((board) => board.address === address));
      return actual.getDirectoryEntryForAddress({
        address,
        directories: testState.directories,
        directoryCodeHint,
        list,
      });
    },
  };
});

vi.mock('../../../hooks/use-community-identifiers', () => ({
  useCommunityIdentifier: (address?: string) => (address ? { name: address } : undefined),
}));

vi.mock('../../../hooks/use-resolved-community-address', () => ({
  useResolvedCommunityAddress: () => testState.resolvedCommunityAddress,
}));

vi.mock('../../../hooks/use-stable-community', () => ({
  useCommunityField: <T,>(communityAddress: string | undefined, selector: (community?: Record<string, unknown> & { roles?: Record<string, { role?: string }> }) => T) => {
    const community = communityAddress ? (testState.communities[communityAddress] as Record<string, unknown> | undefined) : undefined;
    return selector(
      communityAddress
        ? ({
            ...community,
            roles: testState.rolesByCommunity[communityAddress],
          } as Record<string, unknown> & { roles?: Record<string, { role?: string }> })
        : undefined,
    );
  },
}));

vi.mock('../../../hooks/use-fetch-gif-first-frame', () => ({
  default: () => ({
    status: testState.gifFrameStatus,
  }),
}));

vi.mock('../../../hooks/use-is-community-offline', () => ({
  default: () => ({
    isOffline: testState.isOffline,
    isOnlineStatusLoading: testState.isOnlineStatusLoading,
    offlineTitle: testState.offlineTitle,
  }),
}));

vi.mock('../../../hooks/use-is-mobile', () => ({
  default: () => false,
}));

vi.mock('../../../hooks/use-publish-post', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    default: function usePublishPostMock({
      communityAddress,
      onAbandonPost,
      onDuplicateMediaRejected,
      onPublishAccepted,
      onPublishError,
      onPendingPost,
    }: {
      communityAddress?: string;
      onAbandonPost?: () => void;
      onDuplicateMediaRejected?: (error: string) => void;
      onPublishAccepted?: () => void;
      onPublishError?: (error: Error) => void;
      onPendingPost?: (accountCommentIndex: number, pendingPost: Record<string, unknown>) => void;
    }) {
      const [, forceUpdate] = React.useReducer((value: number) => value + 1, 0);
      testState.onAbandonPost = onAbandonPost;
      testState.onDuplicateMediaRejected = onDuplicateMediaRejected;
      testState.onPublishAccepted = onPublishAccepted;
      testState.onPublishError = onPublishError;
      testState.onPendingPost = onPendingPost;
      const getPublishPostOptions = React.useCallback(
        () => ({
          ...(communityAddress ? { communityAddress } : {}),
          ...testState.publishPostOptions,
        }),
        [communityAddress],
      );
      const publishPost = React.useCallback(
        (options?: Record<string, unknown>, attempt?: unknown, tripcodeSecret?: unknown) => {
          const sanitizedOptions = Object.entries(options || {}).reduce(
            (acc, [key, value]) => {
              acc[key] = value === '' ? undefined : value;
              return acc;
            },
            {} as Record<string, unknown>,
          );
          testState.publishPostOptions = {
            ...getPublishPostOptions(),
            ...sanitizedOptions,
          };
          testState.publishedPostOptions = testState.publishPostOptions;
          const result = tripcodeSecret ? testState.publishPostMock(options, attempt, tripcodeSecret) : testState.publishPostMock(options, attempt);
          forceUpdate();
          return result;
        },
        [getPublishPostOptions],
      );
      const resetPublishPostOptions = React.useCallback(() => {
        testState.publishPostOptions = {};
        testState.resetPublishPostOptionsMock();
        forceUpdate();
      }, []);
      const setPublishPostOptions = React.useCallback(
        (options: Record<string, unknown>) => {
          const sanitizedOptions = Object.entries(options).reduce(
            (acc, [key, value]) => {
              acc[key] = value === '' ? undefined : value;
              return acc;
            },
            {} as Record<string, unknown>,
          );

          testState.setPublishPostOptionsMock(options);
          testState.publishPostOptions = {
            ...getPublishPostOptions(),
            ...sanitizedOptions,
          };
          forceUpdate();
        },
        [getPublishPostOptions],
      );

      return {
        postIndex: testState.postIndex,
        publishPost,
        publishPostOptions: getPublishPostOptions(),
        resetPublishPostOptions,
        setPublishPostOptions,
      };
    },
  };
});

vi.mock('../../../hooks/use-publish-reply', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    default: function usePublishReplyMock({ cid, postCid, communityAddress }: { cid: string; postCid?: string; communityAddress: string }) {
      const [publishReplyOptions, setPublishReplyOptionsState] = React.useState<Record<string, unknown>>({
        parentCid: cid,
        postCid: postCid ?? cid,
        communityAddress,
      });
      const publishReply = React.useCallback((options?: Record<string, unknown>, attempt?: unknown) => {
        if (options) {
          testState.setPublishReplyOptionsMock(options);
          setPublishReplyOptionsState((previous) => ({ ...previous, ...options }));
        }
        return testState.publishReplyMock(options, attempt);
      }, []);
      const resetPublishReplyOptions = React.useCallback(() => testState.resetPublishReplyOptionsMock(), []);
      const setPublishReplyOptions = React.useCallback((options: Record<string, unknown>) => {
        testState.setPublishReplyOptionsMock(options);
        setPublishReplyOptionsState((previous) => ({ ...previous, ...options }));
      }, []);

      return {
        isResolvingExternalQuotes: testState.isResolvingExternalQuotes,
        publishReply,
        publishReplyError: testState.publishReplyError,
        publishReplyStateMessage: testState.publishReplyStateMessage,
        replyIndex: testState.replyIndex,
        resetPublishReplyOptions,
        setPublishReplyOptions,
        _publishReplyOptions: publishReplyOptions,
      };
    },
  };
});

// The form only asks this hook whether to go on; what it decides is covered by the hook's own tests.
vi.mock('../../../hooks/use-posting-anonymity-confirm', () => ({
  default: () => testState.confirmPostingAnonymityMock,
}));

vi.mock('../../../hooks/use-spam-blocker-precheck', () => ({
  default: (options: { communityAddress?: string }) => {
    testState.precheckHookOptions = options;
    return testState.precheckMock;
  },
}));

vi.mock('../../../hooks/use-file-upload', () => ({
  useFileUpload: () => ({
    chooseFile: testState.chooseFileMock,
    chooseFiles: testState.chooseFilesMock,
    uploadAttachment: testState.uploadAttachmentMock,
    isUploading: testState.uploadPhase !== null,
    uploadPhase: testState.uploadPhase,
  }),
}));

vi.mock('../../loading-ellipsis/loading-ellipsis', () => ({
  default: ({ string }: { string: string }) => createElement('span', { 'data-testid': 'loading-ellipsis' }, string),
}));

vi.mock('../../../lib/utils/media-utils', () => {
  const getTwimgMediaFilePublishUrl = (link: string) => {
    try {
      const url = new URL(link.trim());
      const pathParts = url.pathname.split('/').filter(Boolean);
      const [mediaPath, mediaId] = pathParts;
      const format = url.searchParams.get('format')?.toLowerCase();
      if (url.hostname !== 'pbs.twimg.com' || pathParts.length !== 2 || mediaPath !== 'media' || !mediaId || mediaId.includes('.')) return undefined;
      if (!format || !['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(format)) return undefined;
      return `https://pbs.twimg.com/media/${mediaId}.${format}`;
    } catch {
      return undefined;
    }
  };

  return {
    MAX_GALLERY_FILES: 20,
    getDisplayMediaInfoType: (type: string, t: (key: string) => string) => t(type),
    getLinkMediaInfo: (link: string) => {
      const path = (() => {
        try {
          return new URL(link).pathname;
        } catch {
          return link;
        }
      })();
      if (getTwimgMediaFilePublishUrl(link)) {
        return { type: 'image', url: link };
      }
      if (path.endsWith('.gif')) {
        return { type: 'gif', url: link };
      }
      if (path.endsWith('.jpg') || path.endsWith('.jpeg') || path.endsWith('.png')) {
        return { type: 'image', url: link };
      }
      if (path.endsWith('.mp4')) {
        return { type: 'video', url: link };
      }
      if (path.endsWith('.mp3')) {
        return { type: 'audio', url: link };
      }
      if (link.includes('youtube.com')) {
        return { patternThumbnailUrl: 'https://img.youtube.com/vi/abc123/maxresdefault.jpg', type: 'iframe', url: link };
      }
      return { type: 'webpage', url: link };
    },
    getTwimgMediaFilePublishUrl,
    getYouTubeThumbnailUrlFromLink: (link: string) => {
      try {
        const url = new URL(link);
        if (!url.hostname.includes('youtube.com')) return undefined;
        const videoId = url.searchParams.get('v');
        return videoId ? `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg` : undefined;
      } catch {
        return undefined;
      }
    },
    isVimeoVideoLink: (link: string) => /^https:\/\/vimeo\.com\/\d+$/.test(link.trim()),
    getVimeoThumbnailFileUrlFromLink: async (link: string) => {
      const videoId = link.trim().match(/^https:\/\/vimeo\.com\/(\d+)$/)?.[1];
      return videoId ? `https://i.vimeocdn.com/video/${videoId}-abc-d_1280.jpg` : undefined;
    },
    getBestAvailableYouTubeThumbnailUrlFromLink: async (link: string) => {
      if (testState.bestAvailableYouTubeThumbnailMock) {
        return testState.bestAvailableYouTubeThumbnailMock(link);
      }

      try {
        const url = new URL(link);
        if (!url.hostname.includes('youtube.com')) return undefined;
        const videoId = url.searchParams.get('v');
        return videoId ? `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg` : undefined;
      } catch {
        return undefined;
      }
    },
  };
});

vi.mock('../../../lib/media-hosting/show-upload-controls', () => ({
  getMediaHostingRuntime: () => testState.mediaHostingRuntime,
  getShowUploadControls: () => testState.showUploadControls,
}));

vi.mock('../../../stores/use-media-hosting-store', () => ({
  default: (selector: (state: { uploadMode: string; preferredProvider: string; showLinkField: boolean }) => unknown) =>
    selector({
      uploadMode: testState.uploadMode,
      preferredProvider: 'forge',
      showLinkField: testState.showLinkField,
    }),
}));

vi.mock('lodash/debounce', () => ({
  default: <T extends (...args: any[]) => void>(fn: T, wait = 0) => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const wrapped = ((...args: Parameters<T>) => {
      if (timeout) {
        clearTimeout(timeout);
      }
      timeout = setTimeout(() => fn(...args), wait);
    }) as T & { cancel: () => void };
    wrapped.cancel = () => {
      if (timeout) {
        clearTimeout(timeout);
      }
      timeout = undefined;
    };
    return wrapped;
  },
}));

let container: HTMLDivElement;
let root: Root;

// A flag board's challenges: the spam blocker at index 0, the flags challenge at index 1.
const FLAG_BOARD_CHALLENGES = [
  { type: 'url/iframe', challenge: 'https://spamblocker.example/api/v1/precheck' },
  { type: 'url/iframe', description: 'Add verified flag assertions to Bitsocial comments.' },
];

const flushEffects = async (count = 4) => {
  for (let i = 0; i < count; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const renderPostForm = async (initialEntry: string) => {
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: [initialEntry] },
        createElement(
          Routes,
          {},
          createElement(Route, { path: '/all/*', element: createElement(PostForm) }),
          createElement(Route, { path: '/subs/*', element: createElement(PostForm) }),
          createElement(Route, { path: '/mod/*', element: createElement(PostForm) }),
          createElement(Route, { path: '/:boardIdentifier/thread/:commentCid/*', element: createElement(PostForm) }),
          createElement(Route, { path: '/:boardIdentifier/*', element: createElement(PostForm) }),
        ),
      ),
    );
  });
  await flushEffects();
};

const KeyedPostForm = () => {
  const location = useLocation();
  return createElement(PostForm, { key: location.pathname });
};

const renderNavigablePostForm = async (initialEntry: string) => {
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: [initialEntry] },
        createElement(
          React.Fragment,
          {},
          createElement(Link, { to: '/biz' }, 'go_biz'),
          createElement(Link, { to: '/biz?search=first' }, 'go_biz_first_search'),
          createElement(Link, { to: '/biz?search=second' }, 'go_biz_second_search'),
          createElement(Link, { to: '/biz/thread/thread-cid' }, 'go_thread'),
          createElement(
            Routes,
            {},
            createElement(Route, { path: '/:boardIdentifier/thread/:commentCid/*', element: createElement(KeyedPostForm) }),
            createElement(Route, { path: '/:boardIdentifier/*', element: createElement(KeyedPostForm) }),
          ),
        ),
      ),
    );
  });
  await flushEffects();
};

const toggleVerification = async (open: boolean) => {
  const details = container.querySelector<HTMLDetailsElement>('table details')!;
  await act(async () => {
    details.open = open;
    details.dispatchEvent(new Event('toggle'));
  });
};

const clickByText = async (scope: ParentNode, text: string, index = 0) => {
  const button = Array.from(scope.querySelectorAll('button')).filter((candidate) => candidate.textContent === text)[index] as HTMLButtonElement | undefined;
  await act(async () => {
    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await vi.dynamicImportSettled();
  });
};

const clickLinkByText = async (scope: ParentNode, text: string, index = 0) => {
  const link = Array.from(scope.querySelectorAll('a')).filter((candidate) => candidate.textContent === text)[index] as HTMLAnchorElement | undefined;
  await act(async () => {
    link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await flushEffects();
};

const dispatchInput = async (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  await act(async () => {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
    descriptor?.set?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
};

const waitForOptionsValidation = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, POST_OPTIONS_VALIDATION_DELAY_MS + 20));
  });
};

const waitForContentLengthValidation = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1020));
  });
};

const dispatchChange = async (element: HTMLInputElement | HTMLSelectElement, value: string | boolean) => {
  await act(async () => {
    if (typeof value === 'boolean' && 'checked' in element) {
      element.checked = value;
    } else {
      element.value = String(value);
    }
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
};

describe('PostForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePostFormDraftsStore.setState({ forms: {} });
    usePendingPostNavigationStore.getState().clearPendingPostNavigation();
    testState.account = {
      author: { address: 'alice.bso', displayName: 'Alice' },
      subscriptions: ['music-posting.bso'],
    };
    testState.accountComment = undefined;
    testState.bestAvailableYouTubeThumbnailMock = undefined;
    testState.accountCommunityAddresses = ['mod.bso'];
    testState.comments = {};
    testState.directories = [
      { address: 'music-posting.bso', features: {}, title: '/mu/ - Music' },
      { address: 'politically-incorrect.bso', directoryCode: 'pol', features: { hasFlags: true }, title: '/pol/ - Politically Incorrect' },
      { address: 'sports-posting.bso', directoryCode: 'sp', features: { hasFlags: true }, title: '/sp/ - Sports' },
      { address: 'random-nsfw.bso', features: {}, title: '/b/ - Random' },
      {
        address: 'flash-posting.bso',
        directoryCode: 'f',
        features: { postFlairs: true, requirePostFlairs: true, requirePostLink: true, requirePostLinkIsMedia: false },
        title: '/f/ - Flash',
      },
      { address: 'technology-posting.bso', directoryCode: 'g', features: {}, title: '/g/ - Technology' },
      { address: 'site-feedback.bso', directoryCode: 'q', features: {}, title: '/q/ - 5chan Feedback' },
      { address: 'silly-stuff.bso', features: {}, title: '/s5s/ - Silly Stuff' },
      { address: 'traditional-games.bso', features: {}, title: '/tg/ - Traditional Games' },
      { address: 'mod.bso', features: {}, title: '/mod/ - Moderation' },
    ];
    testState.directoryListsByCode = {};
    testState.editedComment = undefined;
    testState.gifFrameStatus = 'idle';
    testState.isOffline = false;
    testState.isOnlineStatusLoading = false;
    testState.uploadPhase = null;
    testState.isResolvingExternalQuotes = false;
    testState.mediaHostingRuntime = 'web';
    testState.mediaLinkLoadMock.mockReset();
    testState.mediaLinkLoadMock.mockResolvedValue(true);
    testState.offlineTitle = 'offline board';
    testState.onAbandonPost = undefined;
    testState.onDuplicateMediaRejected = undefined;
    testState.onPublishAccepted = undefined;
    testState.onPublishError = undefined;
    testState.onPendingPost = undefined;
    testState.postIndex = undefined;
    testState.publishedPostOptions = undefined;
    testState.publishPostOptions = {};
    testState.publishReplyError = null;
    testState.publishReplyStateMessage = null;
    testState.replyIndex = undefined;
    testState.resolvedCommunityAddress = undefined;
    testState.rolesByCommunity = {};
    testState.showLinkField = false;
    testState.showUploadControls = true;
    testState.uploadMode = 'always';
    testState.communities = {
      'music-posting.bso': { address: 'music-posting.bso' },
      'traditional-games.bso': { address: 'traditional-games.bso' },
    };
    testState.chooseFileMock.mockReset();
    testState.chooseFileMock.mockResolvedValue(null);
    testState.chooseFilesMock.mockReset();
    testState.chooseFilesMock.mockResolvedValue([]);
    testState.uploadAttachmentMock.mockReset();
    testState.confirmPostingAnonymityMock.mockReset();
    testState.confirmPostingAnonymityMock.mockReturnValue(true);
    testState.precheckMock.mockReset();
    testState.precheckMock.mockResolvedValue({ status: 'skipped' });
    usePendingUploadPostStore.setState({ pendingUploadPosts: [] });
    testState.navigateMock.mockReset();
    testState.publishPostMock.mockReset();
    testState.publishReplyMock.mockReset();
    testState.resetPublishPostOptionsMock.mockReset();
    testState.resetPublishReplyOptionsMock.mockReset();
    testState.setAccountMock.mockReset();
    testState.setPublishPostOptionsMock.mockReset();
    testState.setPublishReplyOptionsMock.mockReset();
    Object.defineProperty(globalThis, 'alert', {
      configurable: true,
      value: vi.fn(),
      writable: true,
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    usePendingPostNavigationStore.getState().clearPendingPostNavigation();
    vi.unstubAllGlobals();
  });

  it('records validation failure without draft contents and sends nothing for composing', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    await clickByText(container.querySelector('table') as HTMLTableElement, 'post');
    await dispatchInput(container.querySelector('textarea') as HTMLTextAreaElement, 'private draft');
    await act(async () => {
      root.render(null);
    });
    await renderPostForm('/mu');
    await dispatchInput(container.querySelector('textarea') as HTMLTextAreaElement, 'private draft edited');
    expect(testState.analyticsMock.mock.calls).toEqual([['post_validation_failed', { kind: 'thread' }]]);
  });

  it('shows the closed-thread notice when the current post can no longer receive replies', async () => {
    testState.comments = {
      'thread-cid': {
        locked: true,
        postCid: 'thread-cid',
      },
    };

    await renderPostForm('/mu/thread/thread-cid');

    expect(container.textContent).toContain('thread_closed');
    expect(container.textContent).toContain('may_not_reply');
  });

  it('shows the closed-thread notice for archived threads', async () => {
    testState.comments = {
      'thread-cid': {
        postCid: 'thread-cid',
        commentModeration: {
          archived: true,
        },
      },
    };

    await renderPostForm('/mu/thread/thread-cid');

    expect(container.textContent).toContain('thread_archived');
    expect(container.textContent).toContain('may_not_reply');
  });

  it('previews the selected board’s ordered checks without starting a publication or opening challenge content', async () => {
    testState.communities['music-posting.bso'] = {
      challenges: [
        { type: 'url/iframe', description: 'Custom <script>check</script>', challenge: 'https://example.org/private', pendingApproval: true },
        { type: 'text/plain', description: 'Moderate Bitsocial publications with AI.', exclude: [{ publicationType: { post: true } }] },
        { type: 'text/plain', description: 'Custom <script>check</script>', exclude: [{ publicationType: { post: true }, postCount: 5 }] },
      ],
    };
    testState.communities['mod.bso'] = { challenges: [] };
    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');
    expect(container.textContent).not.toContain('verification');
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="board"]')!;
    await dispatchChange(select, 'music-posting.bso');
    const summary = container.querySelector('table summary')!;
    expect(summary.closest('tr')?.cells[0].textContent).toBe('verification');
    expect(summary.textContent).toBe('verification_board_challenges:3 [show]');
    expect(container.querySelector('ol')).toBeNull();
    await toggleVerification(true);
    expect(summary.textContent).toBe('verification_board_challenges:3 [hide]');
    expect(Array.from(container.querySelectorAll('ol li'), (item) => item.textContent)).toEqual([
      'Custom <script>check</script> (verification_approval)',
      'verification_ai (verification_skipped)',
      'Custom <script>check</script>',
    ]);
    expect(container.querySelector('ol script, iframe')).toBeNull();
    expect(container.innerHTML).not.toContain('example.org/private');
    expect(container.querySelector('details a')).toBeNull();
    expect(container.querySelector('details')?.textContent).toContain('verification_post_hint');

    await dispatchChange(select, 'mod.bso');
    expect(container.querySelector('ol')).toBeNull();
    expect(container.textContent).toContain('verification_board_challenges:0');
    expect(container.querySelector('details')).toBeNull();
    await dispatchChange(select, 'music-posting.bso');
    expect(container.querySelector('details')?.open).toBe(false);
    expect(container.querySelector('ol')).toBeNull();
    expect(testState.publishPostMock).not.toHaveBeenCalled();
    expect(testState.precheckMock).not.toHaveBeenCalled();
  });

  it('keeps the verification panel and its label in sync when the same board restores its challenges', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    const challenges = [{ type: 'text/plain', description: 'Question' }];
    testState.communities['music-posting.bso'] = { challenges };
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    await toggleVerification(true);

    testState.communities['music-posting.bso'] = { challenges: [] };
    await renderPostForm('/mu');
    expect(container.querySelector('details')).toBeNull();

    testState.communities['music-posting.bso'] = { challenges };
    await renderPostForm('/mu');
    expect(container.querySelector('details')?.open).toBe(true);
    expect(container.querySelector('summary')?.textContent).toBe('verification_board_challenges:1 [hide]');
    expect(container.querySelector('ol li')?.textContent).toBe('Question');
  });

  it('keeps the same editor usable while the verification preview suspends', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = { challenges: [{ type: 'text/plain', description: 'Question' }] };
    const verification = await import('../../board-verification');
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const preview = vi.spyOn(verification, 'PostingVerification').mockImplementation(() => {
      throw pending;
    });
    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');
    const editor = container.querySelector('textarea')!;
    try {
      expect(container.querySelector('table [data-testid="loading-ellipsis"]')?.closest('tr')?.textContent).toBe('verificationloading');
      await dispatchInput(editor, 'Still typing');
    } finally {
      preview.mockRestore();
      await act(async () => finish());
    }
    expect(container.querySelector('textarea')).toBe(editor);
    expect(editor.value).toBe('Still typing');
    expect(container.querySelector('summary')?.textContent).toBe('verification_board_challenges:1 [show]');
    expect(container.querySelector('details')?.open).toBe(false);
  });

  it('distinguishes loading and unavailable challenge data from an empty list', async () => {
    testState.resolvedCommunityAddress = 'other.bso';
    testState.communities['other.bso'] = { syncState: 'loading' };
    await renderPostForm('/other.bso');
    await clickByText(container, 'start_new_thread');
    expect(container.textContent).toContain('verificationloading');
    testState.communities['other.bso'] = { syncState: 'failed' };
    await renderPostForm('/other.bso');
    expect(container.textContent).toContain('verification_unknown');
    expect(container.textContent).not.toContain('verification (0)');
  });

  it('marks only known exemptions for an inline reply on an unlisted board', async () => {
    testState.resolvedCommunityAddress = 'independent.bso';
    testState.communities['independent.bso'] = {
      challenges: [
        { type: 'text/plain', description: 'Thread only', exclude: [{ publicationType: { reply: true } }] },
        { type: 'text/plain', description: 'Replies', exclude: [{ publicationType: { post: true } }] },
      ],
    };
    await renderPostForm('/independent.bso/thread/post-1');
    await clickByText(container, 'post_a_reply');
    expect(container.querySelector('details')?.open).toBe(false);
    await toggleVerification(true);
    expect(Array.from(container.querySelectorAll('ol li'), (item) => item.textContent)).toEqual(['Thread only (verification_skipped)', 'Replies']);
    await toggleVerification(false);
    expect(container.querySelector('ol')).toBeNull();
  });

  it('opens the new-thread form, validates all-view requirements, and publishes a board post', async () => {
    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    expect(table).toBeTruthy();

    await clickByText(table as HTMLTableElement, 'choose_file');
    expect(testState.chooseFileMock).toHaveBeenCalledTimes(1);

    await clickByText(table as HTMLTableElement, 'post');
    expect(globalThis.alert).not.toHaveBeenCalled();
    expect(container.textContent).toContain('error: empty_comment_alert');
    expect(table?.querySelector('tbody tr.rules')?.textContent).toContain('Please read the Rules and FAQ before posting.');
    expect(table?.querySelector('tfoot')?.textContent).toContain('error: empty_comment_alert');
    expect(table?.querySelector('tbody')?.nextElementSibling).toBe(table?.querySelector('tfoot'));

    const textInputs = table?.querySelectorAll<HTMLInputElement>('input[type="text"]') || [];
    const nameInput = textInputs[0];
    const optionsInput = textInputs[1];
    const subjectInput = textInputs[2];
    const linkInput = textInputs[3];
    const textarea = table?.querySelector('textarea');
    const select = table?.querySelector('select');

    expect(nameInput).toBeTruthy();
    expect(optionsInput?.getAttribute('aria-label')).toBe('options');
    expect(subjectInput).toBeTruthy();
    expect(linkInput).toBeTruthy();
    expect(linkInput?.getAttribute('placeholder')).toBe('https://website.com/image.jpg');
    expect(textarea).toBeTruthy();
    expect(select).toBeTruthy();
    expect(select?.className).toContain('boardSelector');

    await dispatchInput(linkInput as HTMLInputElement, 'not-a-url');
    await clickByText(table as HTMLTableElement, 'post');
    expect(globalThis.alert).not.toHaveBeenCalled();
    expect(container.textContent).toContain('error: invalid_url_alert');

    await dispatchInput(linkInput as HTMLInputElement, 'https://example.com/page');
    await clickByText(table as HTMLTableElement, 'post');
    expect(globalThis.alert).not.toHaveBeenCalled();
    expect(container.textContent).toContain('error: link_not_image_or_video_alert');
    expect(testState.publishPostMock).not.toHaveBeenCalled();

    await dispatchInput(textarea as HTMLTextAreaElement, 'A valid body');
    await dispatchInput(linkInput as HTMLInputElement, 'https://litter.catbox.moe/4p9wb8r6429l8n9s.jpg');
    await clickByText(table as HTMLTableElement, 'post');
    expect(globalThis.alert).not.toHaveBeenCalled();
    expect(container.textContent).toContain('error: expiring_media_link_alert:litter.catbox.moe');
    expect(testState.publishPostMock).not.toHaveBeenCalled();

    await dispatchInput(linkInput as HTMLInputElement, '');
    await clickByText(table as HTMLTableElement, 'post');
    expect(globalThis.alert).not.toHaveBeenCalled();
    expect(container.textContent).toContain('error: no_board_selected_warning');

    await dispatchChange(select as HTMLSelectElement, 'music-posting.bso');
    await dispatchInput(nameInput as HTMLInputElement, 'Alice Cooper');
    await dispatchInput(subjectInput as HTMLInputElement, 'A thread');

    const spoilerToggle = table?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (spoilerToggle) {
      await dispatchChange(spoilerToggle, true);
    }

    // Declining the warning for a board that does not anonymize its posters keeps the thread unsent.
    testState.confirmPostingAnonymityMock.mockReturnValueOnce(false);
    await clickByText(table as HTMLTableElement, 'post');
    expect(testState.publishPostMock).not.toHaveBeenCalled();

    (globalThis.alert as ReturnType<typeof vi.fn>).mockClear();
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.setPublishPostOptionsMock).toHaveBeenCalledWith({ communityAddress: 'music-posting.bso' });
  });

  it('does not reuse the previous account display name after switching to an anonymous account', async () => {
    testState.account = {
      author: { address: 'dev-account.bso', displayName: 'Old Dev Name' },
      subscriptions: ['music-posting.bso'],
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const devNameInput = container.querySelectorAll<HTMLInputElement>('input[type="text"]')[0];
    await dispatchInput(devNameInput, '5chan Dev');
    expect(testState.publishPostOptions.displayName).toBe('5chan Dev');

    testState.account = {
      author: { address: 'anonymous-account' },
      subscriptions: ['music-posting.bso'],
    };
    await renderPostForm('/mu');

    const table = container.querySelector('table') as HTMLTableElement;
    const nameInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[0];
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    expect(nameInput.value).toBe('');
    await dispatchInput(textarea, 'Account switch regression');
    await clickByText(table, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: undefined }),
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('publishes a tripcode name without its password and keeps the password out of the account', async () => {
    testState.account = {
      author: { address: 'alice.bso', displayName: 'Alice' },
      subscriptions: ['music-posting.bso'],
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const nameInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[0];
    await dispatchInput(nameInput, 'Alice#hunter2##swordfish');
    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'Tripcode thread');
    await clickByText(table, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Alice' }), expect.objectContaining({ finish: expect.any(Function) }), {
      normal: 'hunter2',
      secure: 'swordfish',
    });
    const published = JSON.stringify([testState.publishPostOptions, testState.setPublishPostOptionsMock.mock.calls, testState.setAccountMock.mock.calls]);
    expect(published).not.toContain('hunter2');
    expect(published).not.toContain('swordfish');
    expect(testState.setAccountMock).toHaveBeenLastCalledWith(expect.objectContaining({ author: expect.objectContaining({ displayName: 'Alice' }) }));
  });

  it.each([
    ['Alice#hunter2 ', [{ normal: 'hunter2 ' }]],
    ['Alice#  ', []],
  ])('signs %j with the password as typed, and with none of only spaces', async (nameField, tripcodeSecretArgs) => {
    testState.account = {
      author: { address: 'alice.bso', displayName: 'Alice' },
      subscriptions: ['music-posting.bso'],
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    await dispatchInput(table.querySelectorAll<HTMLInputElement>('input[type="text"]')[0], nameField);
    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'Tripcode thread');
    await clickByText(table, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: 'Alice' }),
      expect.objectContaining({ finish: expect.any(Function) }),
      ...tripcodeSecretArgs,
    );
  });

  it('converts YouTube links to thumbnail file links on media-only post forms', async () => {
    const youtubeLink = 'https://www.youtube.com/watch?v=abc123';
    const thumbnailLink = 'https://img.youtube.com/vi/abc123/maxresdefault.jpg';

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const select = table.querySelector('select') as HTMLSelectElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[3];
    const getConversionNotice = () =>
      Array.from(container.querySelectorAll<HTMLDivElement>('div'))
        .reverse()
        .find((element) => element.textContent?.includes('youtube_thumbnail_link_conversion_notice'));

    await dispatchChange(select, 'music-posting.bso');

    vi.useFakeTimers();
    try {
      await dispatchInput(textarea, 'test');
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      await dispatchInput(linkInput, youtubeLink);

      expect(linkInput.value).toBe(youtubeLink);
      expect(linkInput.disabled).toBe(true);
      expect(container.textContent).toContain('youtube_thumbnail_link_conversion_notice');
      expect(container.textContent).toContain('3');
      expect(table.textContent).toContain('youtube_thumbnail_link_conversion_notice');
      expect(getConversionNotice()?.className).toContain('formError');
      expect(getConversionNotice()?.closest('tfoot')).toBeTruthy();

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(container.textContent).toContain('2');
      expect(linkInput.disabled).toBe(true);

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(container.textContent).toContain('1');
      expect(linkInput.disabled).toBe(true);

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });

      expect(linkInput.value).toBe(thumbnailLink);
      expect(linkInput.disabled).toBe(false);
      expect(textarea.value).toBe(`test ${youtubeLink}`);
      expect(container.textContent).not.toContain('youtube_thumbnail_link_conversion_notice');
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }

    await clickByText(table, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.publishedPostOptions?.link).toBe(thumbnailLink);
    expect(testState.publishedPostOptions?.content).toBe(`test ${youtubeLink}`);
  });

  it('converts Vimeo links to thumbnail file links on media-only post forms', async () => {
    const vimeoLink = 'https://vimeo.com/1070224898';
    const thumbnailLink = 'https://i.vimeocdn.com/video/1070224898-abc-d_1280.jpg';

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const select = table.querySelector('select') as HTMLSelectElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[3];

    await dispatchChange(select, 'music-posting.bso');
    await dispatchInput(textarea, 'test');
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    await dispatchInput(linkInput, vimeoLink);

    expect(linkInput.disabled).toBe(true);
    expect(table.textContent).toContain('vimeo_thumbnail_link_conversion_notice');
    expect(table.textContent).not.toContain('youtube_thumbnail_link_conversion_notice');

    await clickByText(table, 'post');

    expect(linkInput.value).toBe(thumbnailLink);
    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.publishedPostOptions?.link).toBe(thumbnailLink);
    expect(testState.publishedPostOptions?.content).toBe(`test ${vimeoLink}`);
  });

  it('requires a link when live community features require post links', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = {
      address: 'music-posting.bso',
      features: { requirePostLink: true },
    };

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[3];

    await dispatchInput(textarea, 'Link required thread');
    await clickByText(table, 'post');

    expect(container.textContent).toContain('error: post_link_required_alert');
    const linkRequiredError = Array.from(container.querySelectorAll('div')).find((element) => element.textContent === 'error: post_link_required_alert');
    expect(linkRequiredError?.className).toContain('error');
    expect(linkRequiredError?.className).toContain('formError');
    expect(linkRequiredError?.closest('tfoot')).toBeTruthy();
    expect(testState.publishPostMock).not.toHaveBeenCalled();

    await dispatchInput(linkInput, 'https://example.com/thread');
    await clickByText(table, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.publishedPostOptions?.link).toBe('https://example.com/thread');
  });

  it('requires a media link when live community features require post links to be media', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = {
      address: 'music-posting.bso',
      features: { requirePostLink: true, requirePostLinkIsMedia: true },
    };

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[3];

    await dispatchInput(textarea, 'Media required thread');
    await clickByText(table, 'post');

    expect(container.textContent).toContain('error: post_media_link_required_alert');
    const mediaRequiredError = Array.from(container.querySelectorAll('div')).find((element) => element.textContent === 'error: post_media_link_required_alert');
    expect(mediaRequiredError?.className).toContain('error');
    expect(mediaRequiredError?.className).toContain('formError');
    expect(mediaRequiredError?.closest('tfoot')).toBeTruthy();
    expect(testState.publishPostMock).not.toHaveBeenCalled();

    await dispatchInput(linkInput, 'https://example.com/page');
    await clickByText(table, 'post');

    expect(container.textContent).toContain('error: link_not_image_or_video_alert');
    expect(testState.publishPostMock).not.toHaveBeenCalled();

    await dispatchInput(linkInput, 'https://example.com/blocked-image.jpg');
    const publishButton = Array.from(table.querySelectorAll('button')).find((button) => button.textContent === 'post') as HTMLButtonElement;
    expect(publishButton.disabled).toBe(false);

    await act(async () => {
      table.querySelector('img[hidden]')?.dispatchEvent(new Event('error'));
    });

    expect(container.textContent).toContain('failed');
    const mediaLoadError = Array.from(container.querySelectorAll('div')).find((element) => element.textContent === 'error: image_cannot_be_embedded:example.com.');
    expect(mediaLoadError?.className).toContain('formError');
    expect(mediaLoadError?.closest('tfoot')).toBeTruthy();
    expect(publishButton.disabled).toBe(false);

    await clickByText(table, 'post');

    expect(testState.mediaLinkLoadMock).not.toHaveBeenCalled();
    expect(testState.publishPostMock).not.toHaveBeenCalled();

    await dispatchInput(linkInput, 'https://example.com/image.jpg');
    expect(publishButton.disabled).toBe(false);
    await clickByText(table, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.publishedPostOptions?.link).toBe('https://example.com/image.jpg');
  });

  it('does not require an empty link when only media links are constrained', async () => {
    testState.resolvedCommunityAddress = 'current-news.bso';
    testState.directories.push({
      address: 'current-news.bso',
      directoryCode: 'news',
      features: { requirePostLink: false, requirePostLinkIsMedia: true },
      title: '/news/ - Current News',
    });
    testState.communities['current-news.bso'] = {
      address: 'current-news.bso',
      features: { requirePostLink: false, requirePostLinkIsMedia: true },
    };

    await renderPostForm('/news');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[3];

    await dispatchInput(textarea, 'News body with source in text');
    await clickByText(table, 'post');

    expect(container.textContent).not.toContain('post_media_link_required_alert');
    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.publishedPostOptions?.link).toBeUndefined();

    testState.publishPostMock.mockClear();
    await dispatchInput(linkInput, 'https://example.com/article');
    await clickByText(table, 'post');

    expect(container.textContent).toContain('error: link_not_image_or_video_alert');
    expect(testState.publishPostMock).not.toHaveBeenCalled();
  });

  it('ignores duplicate post clicks while youtube thumbnail resolution is pending', async () => {
    const youtubeLink = 'https://www.youtube.com/watch?v=slow123';
    const thumbnailLink = 'https://img.youtube.com/vi/slow123/maxresdefault.jpg';
    let resolveThumbnail: (thumbnailLink: string) => void = () => {};
    const thumbnailPromise = new Promise<string | undefined>((resolve) => {
      resolveThumbnail = resolve;
    });
    const resolverMock = vi.fn(() => thumbnailPromise);
    testState.bestAvailableYouTubeThumbnailMock = resolverMock;

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const select = table.querySelector('select') as HTMLSelectElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[3];
    const postButton = Array.from(table.querySelectorAll('button')).find((button) => button.textContent === 'post') as HTMLButtonElement;

    await dispatchChange(select, 'music-posting.bso');
    await dispatchInput(textarea, 'Video body');
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    await dispatchInput(linkInput, youtubeLink);

    await clickByText(table, 'post');
    expect(postButton.disabled).toBe(true);

    await clickByText(table, 'post');
    expect(resolverMock).toHaveBeenCalledTimes(1);
    expect(testState.publishPostMock).not.toHaveBeenCalled();

    await act(async () => {
      resolveThumbnail(thumbnailLink);
      await thumbnailPromise;
      await Promise.resolve();
    });

    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.publishedPostOptions?.link).toBe(thumbnailLink);
    expect(testState.publishedPostOptions?.content).toBe(`Video body ${youtubeLink}`);
  });

  it('ignores duplicate post clicks while publish is pending', async () => {
    let resolvePublish: () => void = () => {};
    const publishPromise = new Promise<void>((resolve) => {
      resolvePublish = resolve;
    });
    testState.publishPostMock.mockReturnValue(publishPromise);

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const select = table.querySelector('select') as HTMLSelectElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const postButton = Array.from(table.querySelectorAll('button')).find((button) => button.textContent === 'post') as HTMLButtonElement;

    await dispatchChange(select, 'music-posting.bso');
    await dispatchInput(textarea, 'Thread body');

    await clickByText(table, 'post');
    expect(postButton.disabled).toBe(true);

    await clickByText(table, 'post');
    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePublish();
      await publishPromise;
    });
    await flushEffects();

    expect(postButton.disabled).toBe(false);
  });

  it('publishes known twimg query-format post links with a path extension without editing the field', async () => {
    const twimgLink = 'https://pbs.twimg.com/media/HJxnhNKWMAAhqFU?format=jpg&name=medium';
    const publishLink = 'https://pbs.twimg.com/media/HJxnhNKWMAAhqFU.jpg';

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const select = table.querySelector('select') as HTMLSelectElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[3];

    await dispatchChange(select, 'music-posting.bso');
    await dispatchInput(textarea, 'Twimg thread');
    await dispatchInput(linkInput, twimgLink);
    await clickByText(table, 'post');

    expect(linkInput.value).toBe(twimgLink);
    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.publishPostMock).toHaveBeenCalledWith(
      {
        challengeRequest: undefined,
        content: 'Twimg thread',
        displayName: 'Alice',
        flairs: undefined,
        link: publishLink,
      },
      expect.objectContaining({ finish: expect.any(Function) }),
    );
    expect(testState.publishedPostOptions?.link).toBe(publishLink);
  });

  it('rewrites known twimg query-format links to their path-extension form when the link field loses focus', async () => {
    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const select = table.querySelector('select') as HTMLSelectElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[3];

    await dispatchChange(select, 'music-posting.bso');

    const blurLinkInput = async () => {
      await act(async () => {
        linkInput.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      });
    };

    // A twimg `?format=jpg` link becomes its `.jpg` form once the field loses focus.
    await dispatchInput(linkInput, 'https://pbs.twimg.com/media/HJxnhNKWMAAhqFU?format=jpg&name=medium');
    expect(linkInput.value).toBe('https://pbs.twimg.com/media/HJxnhNKWMAAhqFU?format=jpg&name=medium');
    await blurLinkInput();
    expect(linkInput.value).toBe('https://pbs.twimg.com/media/HJxnhNKWMAAhqFU.jpg');

    // The detected format is preserved (png stays png).
    await dispatchInput(linkInput, 'https://pbs.twimg.com/media/ZZZ9?format=png&name=orig');
    await blurLinkInput();
    expect(linkInput.value).toBe('https://pbs.twimg.com/media/ZZZ9.png');

    // Non-twimg links are left untouched.
    await dispatchInput(linkInput, 'https://example.com/photo?format=jpg&name=large');
    await blurLinkInput();
    expect(linkInput.value).toBe('https://example.com/photo?format=jpg&name=large');
  });

  it('shows Oekaki draw controls only on the /i/ board form', async () => {
    testState.directories.push({
      address: 'oekaki-posting.bso',
      directoryCode: 'i',
      features: { requirePostLink: true, requirePostLinkIsMedia: true },
      title: '/i/ - Oekaki',
    });
    testState.communities['oekaki-posting.bso'] = { address: 'oekaki-posting.bso' };
    testState.resolvedCommunityAddress = 'oekaki-posting.bso';

    await renderPostForm('/i');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const drawRow = Array.from(table.querySelectorAll('tr')).find((row) => row.textContent?.includes('Size') && row.textContent?.includes('Replay'));
    expect(table.textContent).toContain('Size');
    expect(table.textContent).toContain('Replay');
    expect(Array.from(table.querySelectorAll('span')).some((span) => span.textContent === '×')).toBe(true);
    expect(drawRow?.textContent).not.toContain(OEKAKI_NO_UPLOAD_WARNING_TEXT);
    expect(Array.from(table.querySelectorAll('button')).some((button) => button.textContent === 'Draw')).toBe(true);
    expect((Array.from(table.querySelectorAll('button')).find((button) => button.textContent === 'Clear') as HTMLButtonElement | undefined)?.disabled).toBe(true);
    // Web with an upload provider (Forge Images) uploads the drawing like any attached file.
    expect(Array.from(table.querySelectorAll('tr.rules li')).map((item) => item.textContent)).toEqual(['Please read the Rules and FAQ before posting.']);

    testState.showUploadControls = false;
    await renderPostForm('/i');
    await clickByText(container, 'start_new_thread');

    const rulesItems = Array.from(container.querySelectorAll('table tr.rules li')).map((item) => item.textContent);
    expect(rulesItems).toEqual(['Please read the Rules and FAQ before posting.', OEKAKI_NO_UPLOAD_WARNING_TEXT]);

    testState.resolvedCommunityAddress = 'music-posting.bso';
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'Draw')).toBe(false);
  });

  it('hides the link to file field for Tegaki while an upload provider takes the drawing, and shows it when none can', async () => {
    testState.uploadMode = 'random';
    testState.directories.push({
      address: 'oekaki-posting.bso',
      directoryCode: 'i',
      features: { requirePostLink: true, requirePostLinkIsMedia: true },
      title: '/i/ - Oekaki',
    });
    testState.communities['oekaki-posting.bso'] = { address: 'oekaki-posting.bso' };
    testState.resolvedCommunityAddress = 'oekaki-posting.bso';

    await renderPostForm('/i');
    await clickByText(container, 'start_new_thread');
    expect(container.querySelector<HTMLInputElement>('input[aria-label="link_to_file"]')?.closest('tr')?.hidden).toBe(true);

    act(() => root.unmount());
    root = createRoot(container);
    testState.uploadMode = 'none';
    testState.showUploadControls = false;
    await renderPostForm('/i');
    await clickByText(container, 'start_new_thread');
    expect(container.querySelector<HTMLInputElement>('input[aria-label="link_to_file"]')?.closest('tr')?.hidden).toBe(false);
  });

  it('restores each location post form visibility and draft after navigation', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    await renderNavigablePostForm('/biz');
    await clickByText(container, 'start_new_thread');

    let table = container.querySelector('table');
    const textarea = table?.querySelector('textarea');
    const optionsInput = table?.querySelector<HTMLInputElement>('[aria-label="options"]');
    const subjectInput = table?.querySelector<HTMLInputElement>('[aria-label="subject"]');
    const linkInput = table?.querySelector<HTMLInputElement>('[aria-label="link"]');
    const spoilerInput = table?.querySelector<HTMLInputElement>('input[type="checkbox"]');

    expect(table).toBeTruthy();
    expect(textarea).toBeTruthy();
    expect(optionsInput).toBeTruthy();
    expect(subjectInput).toBeTruthy();
    expect(linkInput).toBeTruthy();
    expect(spoilerInput).toBeTruthy();

    await dispatchInput(optionsInput as HTMLInputElement, 'nonoko');
    await dispatchInput(subjectInput as HTMLInputElement, 'Saved subject');
    await dispatchInput(textarea as HTMLTextAreaElement, 'saved board draft');
    await dispatchInput(linkInput as HTMLInputElement, 'https://example.com/saved.png');
    await act(async () => {
      spoilerInput?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await clickLinkByText(container, 'go_thread');
    expect(testState.resetPublishPostOptionsMock).toHaveBeenCalledTimes(1);
    expect(container.querySelector('table')).toBeNull();

    await clickByText(container, 'post_a_reply');
    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('');

    await clickLinkByText(container, 'go_biz');

    table = container.querySelector('table');
    expect(table).toBeTruthy();
    expect(table?.querySelector<HTMLInputElement>('[aria-label="options"]')?.value).toBe('nonoko');
    expect(table?.querySelector<HTMLInputElement>('[aria-label="subject"]')?.value).toBe('Saved subject');
    expect(table?.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('saved board draft');
    expect(table?.querySelector<HTMLInputElement>('[aria-label="link"]')?.value).toBe('https://example.com/saved.png');
    expect(table?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(true);

    await clickByText(table as HTMLTableElement, 'post');
    expect(testState.publishPostMock).toHaveBeenCalledWith(
      {
        challengeRequest: undefined,
        content: 'saved board draft',
        displayName: 'Alice',
        flairs: undefined,
        link: 'https://example.com/saved.png',
        spoiler: true,
        title: 'Saved subject',
      },
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('restores the correct post draft when only the location search changes', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    await renderNavigablePostForm('/biz?search=first');
    await clickByText(container, 'start_new_thread');
    await dispatchInput(container.querySelector<HTMLTextAreaElement>('textarea') as HTMLTextAreaElement, 'first search draft');

    await clickLinkByText(container, 'go_biz_second_search');
    await clickByText(container, 'start_new_thread');
    await dispatchInput(container.querySelector<HTMLTextAreaElement>('textarea') as HTMLTextAreaElement, 'second search draft');

    await clickLinkByText(container, 'go_biz_first_search');
    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('first search draft');

    await clickLinkByText(container, 'go_biz_second_search');
    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('second search draft');
  });

  it('shows a 4chan-style flag field on flag boards and publishes the default geographic request', async () => {
    testState.resolvedCommunityAddress = 'politically-incorrect.bso';
    testState.communities['politically-incorrect.bso'] = { address: 'politically-incorrect.bso', challenges: FLAG_BOARD_CHALLENGES };

    await renderPostForm('/pol');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const flagSelect = table?.querySelector<HTMLSelectElement>('select[aria-label="flag"]');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    expect(flagSelect).toBeTruthy();
    expect(flagSelect?.value).toBe('country:auto');
    expect(
      Array.from(flagSelect?.options || [])
        .slice(0, 4)
        .map((option) => option.textContent),
    ).toEqual(['Geographic Location', 'Anarcho-Capitalist', 'Anarchist', 'Black Nationalist']);

    await dispatchInput(textarea as HTMLTextAreaElement, 'flagged post');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledWith(
      {
        content: 'flagged post',
        displayName: 'Alice',
        challengeRequest: {
          challengeAnswers: { 1: 'bitsocial-flags:5chan:flag:country:auto' },
        },
        flairs: [{ type: 'country', code: 'auto', text: 'flag:country:auto' }],
      },
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('shows the /pol/ flag field when a non-primary directory candidate is hosting /pol/', async () => {
    testState.resolvedCommunityAddress = 'nothing-is-beyond-our-reach.bso';
    testState.communities['nothing-is-beyond-our-reach.bso'] = { address: 'nothing-is-beyond-our-reach.bso', challenges: FLAG_BOARD_CHALLENGES };
    testState.directoryListsByCode.pol = {
      directoryCode: 'pol',
      features: { hasFlags: true },
      title: '/pol/ - Politically Incorrect',
      boards: [{ address: 'politically-incorrect.bso' }, { address: 'nothing-is-beyond-our-reach.bso' }],
    };

    await renderPostForm('/pol');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const flagSelect = table?.querySelector<HTMLSelectElement>('select[aria-label="flag"]');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    expect(flagSelect).toBeTruthy();
    expect(flagSelect?.value).toBe('country:auto');

    await dispatchInput(textarea as HTMLTextAreaElement, 'candidate board flag post');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledWith(
      {
        content: 'candidate board flag post',
        displayName: 'Alice',
        challengeRequest: {
          challengeAnswers: { 1: 'bitsocial-flags:5chan:flag:country:auto' },
        },
        flairs: [{ type: 'country', code: 'auto', text: 'flag:country:auto' }],
      },
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('uses a signed required country policy for a board without directory flags', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = {
      address: 'music-posting.bso',
      challenges: [{ ...FLAG_BOARD_CHALLENGES[1], publicOptions: { allowedFlags: 'country', requireFlag: 'true' } }],
    };
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    const table = container.querySelector('table')!;
    const flagSelect = table.querySelector<HTMLSelectElement>('select[aria-label="flag"]')!;
    expect(Array.from(flagSelect.options).map((option) => option.value)).toEqual(['country:auto']);
    await dispatchInput(table.querySelector<HTMLTextAreaElement>('textarea')!, 'signed country post');
    await clickByText(table, 'post');
    expect(testState.publishPostMock).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'signed country post',
        flairs: [{ type: 'country', code: 'auto', text: 'flag:country:auto' }],
        challengeRequest: { challengeAnswers: { 0: 'bitsocial-flags:5chan:flag:country:auto' } },
      }),
      expect.anything(),
    );
  });

  it('preserves a saved None and lets the author explicitly choose a sole required country flag', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = {
      address: 'music-posting.bso',
      challenges: [{ ...FLAG_BOARD_CHALLENGES[1], publicOptions: { allowedFlags: 'country', requireFlag: 'true' } }],
    };
    usePostFormDraftsStore.getState().updateDraft('/mu', { flag: 'none', content: 'saved opt-out' });
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    const flagSelect = container.querySelector<HTMLSelectElement>('select[aria-label="flag"]')!;
    expect(flagSelect.value).toBe('none');
    expect(flagSelect.selectedOptions[0].disabled).toBe(true);
    await clickByText(container, 'post');
    expect(testState.publishPostMock).toHaveBeenLastCalledWith(expect.objectContaining({ flairs: undefined, challengeRequest: undefined }), expect.anything());
    await dispatchChange(flagSelect, 'country:auto');
    expect(container.querySelector('select[aria-label="flag"]')).toBe(flagSelect);
    expect(flagSelect.value).toBe('country:auto');
    await clickByText(container, 'post');
    expect(testState.publishPostMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ flairs: [{ type: 'country', code: 'auto', text: 'flag:country:auto' }] }),
      expect.anything(),
    );
  });

  it('uses signed optional flags for inline replies and preserves None', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = {
      address: 'music-posting.bso',
      challenges: [{ ...FLAG_BOARD_CHALLENGES[1], publicOptions: { allowedFlags: 'pony', requireFlag: 'false' } }],
    };
    await renderPostForm('/mu/thread/post-1');
    await clickByText(container, 'post_a_reply');
    const flagSelect = container.querySelector<HTMLSelectElement>('select[aria-label="flag"]')!;
    expect(flagSelect.value).toBe('none');
    expect(Array.from(flagSelect.options).some((option) => option.value.startsWith('country:') || option.value.startsWith('pol:'))).toBe(false);
    await dispatchInput(container.querySelector<HTMLTextAreaElement>('textarea')!, 'optional reply');
    await clickByText(container, 'post');
    expect(testState.publishReplyMock).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'optional reply', flairs: undefined, challengeRequest: undefined }),
      expect.anything(),
    );
  });

  it('publishes geographic location on /sp/ without showing a flag field', async () => {
    testState.resolvedCommunityAddress = 'sports-posting.bso';
    testState.communities['sports-posting.bso'] = { address: 'sports-posting.bso', challenges: FLAG_BOARD_CHALLENGES };

    await renderPostForm('/sp');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const flagSelect = table?.querySelector<HTMLSelectElement>('select[aria-label="flag"]');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    expect(flagSelect).toBeNull();

    await dispatchInput(textarea as HTMLTextAreaElement, 'sports post');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledWith(
      {
        content: 'sports post',
        displayName: 'Alice',
        challengeRequest: {
          challengeAnswers: { 1: 'bitsocial-flags:5chan:flag:country:auto' },
        },
        flairs: [{ type: 'country', code: 'auto', text: 'flag:country:auto' }],
      },
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('publishes selected political flags from the post form', async () => {
    testState.resolvedCommunityAddress = 'politically-incorrect.bso';

    await renderPostForm('/pol');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const flagSelect = table?.querySelector<HTMLSelectElement>('select[aria-label="flag"]');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    await dispatchChange(flagSelect as HTMLSelectElement, 'pol:AC');
    await dispatchInput(textarea as HTMLTextAreaElement, 'memeflag post');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledWith(
      {
        challengeRequest: undefined,
        content: 'memeflag post',
        displayName: 'Alice',
        flairs: [{ type: 'pol', code: 'AC', text: 'flag:pol:AC' }],
      },
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('shows /f/ upload guidance and publishes the selected flash tag as a post flair', async () => {
    testState.resolvedCommunityAddress = 'flash-posting.bso';

    await renderPostForm('/f');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const flashTagSelect = table?.querySelector<HTMLSelectElement>('select[name="flashTag"]');
    const linkInput = Array.from(table?.querySelectorAll<HTMLInputElement>('input[type="text"]') || []).find((input) => input.getAttribute('aria-label') === 'link');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    expect(flashTagSelect).toBeTruthy();
    expect(flashTagSelect?.value).toBe('');
    expect(Array.from(flashTagSelect?.options || []).map((option) => option.textContent)).toEqual([
      'Choose one:',
      'Hentai',
      'Porn',
      'Japanese',
      'Anime',
      'Game',
      'Loop',
      'Other',
    ]);
    expect(container.textContent).toContain('post_form_flash_upload_prompt');

    await dispatchChange(flashTagSelect as HTMLSelectElement, 'loop');
    await dispatchInput(linkInput as HTMLInputElement, 'https://files.catbox.moe/movie.swf');
    await dispatchInput(textarea as HTMLTextAreaElement, 'flash thread');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledWith(
      {
        challengeRequest: undefined,
        content: 'flash thread',
        displayName: 'Alice',
        flairs: [{ text: 'flash:loop' }],
      },
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('does not publish a flash flair until a tag is selected', async () => {
    testState.resolvedCommunityAddress = 'flash-posting.bso';

    await renderPostForm('/f');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const linkInput = Array.from(table?.querySelectorAll<HTMLInputElement>('input[type="text"]') || []).find((input) => input.getAttribute('aria-label') === 'link');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    await dispatchInput(linkInput as HTMLInputElement, 'https://files.catbox.moe/movie.swf');
    await dispatchInput(textarea as HTMLTextAreaElement, 'flash thread');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledWith(
      {
        challengeRequest: undefined,
        content: 'flash thread',
        displayName: 'Alice',
        flairs: undefined,
      },
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('validates unsupported options and publishes a fortune marker instead of a result', async () => {
    testState.resolvedCommunityAddress = 'random-nsfw.bso';

    await renderPostForm('/b');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const optionsInput = table?.querySelector<HTMLInputElement>('input[aria-label="options"]');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    expect(optionsInput).toBeTruthy();
    expect(textarea).toBeTruthy();

    await dispatchInput(optionsInput as HTMLInputElement, 'x y z');
    expect(container.textContent).not.toContain('Unsupported options');

    await waitForOptionsValidation();
    expect(container.textContent).toContain('Unsupported options: x, y, z.');
    const delayedOptionsError = Array.from(container.querySelectorAll('div')).find((element) => element.textContent === 'Unsupported options: x, y, z.');
    expect(delayedOptionsError?.className).toContain('error');
    expect(delayedOptionsError?.className).toContain('formError');
    expect(delayedOptionsError?.closest('tfoot')).toBeTruthy();

    await dispatchInput(textarea as HTMLTextAreaElement, 'fortune body');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).not.toHaveBeenCalled();

    await dispatchInput(optionsInput as HTMLInputElement, 'fortune');

    expect(container.textContent).not.toContain('Unsupported options');
    expect(testState.publishPostOptions.content).toBe('fortune body[fortune]');

    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.publishPostMock).toHaveBeenCalledWith(
      {
        challengeRequest: undefined,
        content: 'fortune body[fortune]',
        displayName: 'Alice',
        flairs: undefined,
      },
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('counts the fortune marker in post length validation', async () => {
    testState.resolvedCommunityAddress = 'random-nsfw.bso';

    await renderPostForm('/b');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const optionsInput = table.querySelector<HTMLInputElement>('input[aria-label="options"]') as HTMLInputElement;
    const textarea = table.querySelector<HTMLTextAreaElement>('textarea') as HTMLTextAreaElement;
    const longContent = 'x'.repeat(1995);

    await dispatchInput(optionsInput, 'fortune');
    await dispatchInput(textarea, longContent);
    await waitForContentLengthValidation();

    expect(testState.publishPostOptions.content).toBe(`${longContent}[fortune]`);
    expect(container.textContent).toContain('comment_field_too_long');
    expect(table.querySelector('tfoot')?.textContent).toContain('comment_field_too_long');
    expect(testState.publishPostMock).not.toHaveBeenCalled();
  });

  it('supports fortune on the /s5s/ route when directory metadata is not loaded', async () => {
    testState.resolvedCommunityAddress = 'silly-stuff.bso';
    testState.directories = testState.directories.filter((entry) => entry.address !== 'silly-stuff.bso');

    await renderPostForm('/s5s');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const optionsInput = table?.querySelector<HTMLInputElement>('input[aria-label="options"]');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    await dispatchInput(optionsInput as HTMLInputElement, 'fortune');
    await waitForOptionsValidation();

    expect(container.textContent).not.toContain('Unsupported options');

    await dispatchInput(textarea as HTMLTextAreaElement, 'silly fortune');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.publishedPostOptions?.content).toBe('silly fortune[fortune]');
    expect(testState.setPublishPostOptionsMock).toHaveBeenCalledWith({ content: 'silly fortune[fortune]' });
  });

  it('publishes the dice option as a marker on dice-enabled boards', async () => {
    testState.resolvedCommunityAddress = 'quests.bso';

    await renderPostForm('/qst');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const optionsInput = table?.querySelector<HTMLInputElement>('input[aria-label="options"]');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    await dispatchInput(optionsInput as HTMLInputElement, 'dice+1d6+3');
    await waitForOptionsValidation();

    expect(container.textContent).not.toContain('Unsupported options');

    await dispatchInput(textarea as HTMLTextAreaElement, 'dice body');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.publishedPostOptions?.content).toBe('[dice=1d6+3]dice body');
  });

  it('treats fortune as unsupported outside /b/ and /s5s/', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const optionsInput = table?.querySelector<HTMLInputElement>('input[aria-label="options"]');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    await dispatchInput(optionsInput as HTMLInputElement, 'fortune');
    expect(container.textContent).not.toContain('Unsupported options');

    await waitForOptionsValidation();
    expect(container.textContent).toContain('Unsupported options: fortune. Option "fortune" is supported on: /b/, /s5s/.');
    expect(container.querySelector<HTMLAnchorElement>('a[href="/b"]')?.textContent).toBe('/b/');
    expect(container.querySelector<HTMLAnchorElement>('a[href="/s5s"]')?.textContent).toBe('/s5s/');

    await dispatchInput(textarea as HTMLTextAreaElement, 'plain body');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).not.toHaveBeenCalled();
    expect(testState.publishPostOptions.content).toBe('plain body');
  });

  it('combines unavailable and unknown options in one clear post-form message', async () => {
    testState.resolvedCommunityAddress = 'politically-incorrect.bso';
    testState.directories = [...testState.directories, { address: 'politically-incorrect.bso', features: {}, title: '/pol/ - Politically Incorrect' }];

    await renderPostForm('/pol');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const optionsInput = table?.querySelector<HTMLInputElement>('input[aria-label="options"]');

    await dispatchInput(optionsInput as HTMLInputElement, 'sage fortune');
    await waitForOptionsValidation();

    expect(container.textContent).toContain('Unsupported options: sage [learn why], fortune. Option "fortune" is supported on: /b/, /s5s/.');
    expect(container.querySelector<HTMLAnchorElement>('a[href="/faq#sage"]')?.textContent).toBe('learn why');
    expect(container.querySelector<HTMLAnchorElement>('a[href="/b"]')?.textContent).toBe('/b/');
    expect(container.querySelector<HTMLAnchorElement>('a[href="/s5s"]')?.textContent).toBe('/s5s/');
  });

  it('treats dice rolls as unsupported outside /tg/ and /qst/', async () => {
    testState.resolvedCommunityAddress = 'random-nsfw.bso';

    await renderPostForm('/b');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const optionsInput = table?.querySelector<HTMLInputElement>('input[aria-label="options"]');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    await dispatchInput(optionsInput as HTMLInputElement, 'dice+1d6');
    expect(container.textContent).not.toContain('Unsupported options');

    await waitForOptionsValidation();
    expect(container.textContent).toContain('Unsupported options: dice+1d6. Option "dice+1d6" is supported on: /qst/, /tg/.');
    expect(container.querySelector<HTMLAnchorElement>('a[href="/qst"]')?.textContent).toBe('/qst/');
    expect(container.querySelector<HTMLAnchorElement>('a[href="/tg"]')?.textContent).toBe('/tg/');

    await dispatchInput(textarea as HTMLTextAreaElement, 'plain dice');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).not.toHaveBeenCalled();
    expect(testState.publishPostOptions.content).toBe('plain dice');
  });

  it('shows BBCode controls only for board mods and inserts tags into the post textarea', async () => {
    testState.account = {
      author: { address: 'mod.bso', displayName: 'Alice' },
      subscriptions: ['music-posting.bso'],
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.rolesByCommunity = {
      'music-posting.bso': {
        'mod.bso': { role: 'moderator' },
      },
    };

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');
    const boldButton = table?.querySelector<HTMLButtonElement>('button[aria-label="Bold"]');
    const redButton = table?.querySelector<HTMLButtonElement>('button[aria-label="Red text"]');
    const linkButton = table?.querySelector<HTMLButtonElement>('button[aria-label="Link"]');
    const sizeSelect = table?.querySelector<HTMLSelectElement>('select[aria-label="Text size"]');
    const rows = Array.from(table?.querySelectorAll('tr') || []);
    expect(textarea).toBeTruthy();
    expect(boldButton).toBeTruthy();
    expect(redButton).toBeTruthy();
    expect(linkButton).toBeTruthy();
    expect(sizeSelect).toBeTruthy();
    expect(table?.querySelector('select[aria-label="Text color"]')).toBeNull();
    expect(rows.some((row) => row.querySelector('td')?.textContent === 'format')).toBe(true);
    expect(rows.some((row) => row.querySelector('td')?.textContent === 'comment')).toBe(true);
    expect(container.textContent).toContain('warning: posting as moderator');
    const moderatorWarning = Array.from(container.querySelectorAll('div')).find((element) => element.textContent === 'warning: posting as moderator');
    expect(moderatorWarning?.className).toContain('error');
    expect(moderatorWarning?.className).toContain('formError');
    expect(moderatorWarning?.closest('tfoot')).toBeTruthy();
    expect(table?.textContent).not.toContain('Mod editor');
    expect(table?.textContent).not.toContain('mods only');
    expect(table?.querySelector('button[aria-label="Quote"]')).toBeNull();

    await dispatchInput(textarea as HTMLTextAreaElement, 'hello world');
    textarea?.setSelectionRange(0, 5);
    await act(async () => {
      boldButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(textarea?.value).toBe('[b]hello[/b] world');
    expect(testState.setPublishPostOptionsMock).toHaveBeenCalledWith({ content: '[b]hello[/b] world' });

    const worldStart = textarea?.value.indexOf('world') ?? 0;
    textarea?.setSelectionRange(worldStart, worldStart + 'world'.length);
    await act(async () => {
      redButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(textarea?.value).toBe('[b]hello[/b] [color=red]world[/color]');
    expect(testState.setPublishPostOptionsMock).toHaveBeenCalledWith({ content: '[b]hello[/b] [color=red]world[/color]' });

    const helloStart = textarea?.value.indexOf('hello') ?? 0;
    textarea?.setSelectionRange(helloStart, helloStart + 'hello'.length);
    await dispatchChange(sizeSelect as HTMLSelectElement, '24');

    expect(textarea?.value).toBe('[b][size=24]hello[/size][/b] [color=red]world[/color]');
    expect(testState.setPublishPostOptionsMock).toHaveBeenCalledWith({ content: '[b][size=24]hello[/size][/b] [color=red]world[/color]' });

    const linkedWorldStart = textarea?.value.indexOf('world') ?? 0;
    textarea?.setSelectionRange(linkedWorldStart, linkedWorldStart + 'world'.length);
    await act(async () => {
      linkButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const linkedContent = '[b][size=24]hello[/size][/b] [color=red][url=https://example.com]world[/url][/color]';
    expect(textarea?.value).toBe(linkedContent);
    expect(testState.setPublishPostOptionsMock).toHaveBeenCalledWith({ content: linkedContent });

    await clickByText(table as HTMLTableElement, 'Preview');
    const preview = table?.querySelector('[aria-label="BBCode preview"]');
    expect(preview?.textContent).toContain('hello');
    expect(preview?.textContent).toContain('world');
    expect(preview?.querySelector('a')?.getAttribute('href')).toBe('https://example.com/');
    expect(table?.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe(linkedContent);

    await clickByText(table as HTMLTableElement, 'Edit');
    expect(table?.querySelector('[aria-label="BBCode preview"]')).toBeNull();

    testState.rolesByCommunity = {};
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    expect(container.querySelector('button[aria-label="Bold"]')).toBeNull();
    expect(container.textContent).not.toContain('mods only');
    expect(container.textContent).not.toContain('warning: posting as moderator');
  });

  it('uses the 5chan dev label for known developer moderator posts', async () => {
    testState.account = {
      author: { address: 'bitsocialist.bso', displayName: 'Tom' },
      subscriptions: ['music-posting.bso'],
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.rolesByCommunity = {
      'music-posting.bso': {
        'bitsocialist.bso': { role: 'owner' },
      },
    };

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    expect(container.textContent).toContain('warning: posting as 5chan dev');
  });

  it('shows a thread with a chosen file as pending at once, leaving the spam check and the upload to the publisher', async () => {
    const file = new File(['png'], 'chosen.png', { type: 'image/png' });
    const attachment = { kind: 'file', file, name: 'chosen.png', mimeType: 'image/png' };
    const challenges = [{ type: 'url/iframe', challenge: 'https://spamblocker.example/api/v1/precheck' }];
    testState.uploadMode = 'random';
    testState.directories[0] = { address: 'music-posting.bso', features: { requirePostLinkIsMedia: true }, title: '/mu/ - Music' };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = { address: 'music-posting.bso', challenges };
    testState.chooseFileMock.mockResolvedValue(attachment);
    testState.account = { ...testState.account, id: 'account-1' };

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const linkInput = table.querySelector<HTMLInputElement>('input[aria-label="link_to_file"]') as HTMLInputElement;
    expect(linkInput.closest('tr')?.hidden).toBe(true);

    await clickByText(table, 'choose_file');
    expect(table.textContent).toContain('chosen.png');
    expect(testState.uploadAttachmentMock).not.toHaveBeenCalled();

    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'uploaded body');
    await clickByText(table, 'post');

    expect(testState.precheckMock).not.toHaveBeenCalled();
    expect(testState.uploadAttachmentMock).not.toHaveBeenCalled();
    expect(testState.publishPostMock).not.toHaveBeenCalled();
    const pendingUploadPost = usePendingUploadPostStore.getState().pendingUploadPosts[0];
    expect(pendingUploadPost).toMatchObject({
      // The publisher sends the post back to its form if another account is active by the time it publishes.
      accountId: 'account-1',
      attachment,
      boardChallenges: challenges,
      boardPath: 'mu',
      nonokoRedirectPath: null,
      phase: 'spam_check',
      post: { communityAddress: 'music-posting.bso', content: 'uploaded body' },
      publishOptions: { communityAddress: 'music-posting.bso', content: 'uploaded body' },
    });
    expect(pendingUploadPost?.publishOptions.link).toBeUndefined();
    expect(testState.navigateMock).toHaveBeenCalledWith('/pending/upload', {
      flushSync: true,
      state: { boardPath: 'mu', pendingPost: pendingUploadPost?.post, pendingUploadId: pendingUploadPost?.id },
    });
    // The draft keeps the file, so a stopped check or a failed upload returns to the form with it.
    expect(usePostFormDraftsStore.getState().forms[pendingUploadPost?.draftKey ?? '']?.draft.attachment).toEqual(attachment);
  });

  it('posts several chosen files as a new thread on a board that takes a gallery, the first as its link', async () => {
    const files = ['first.png', 'second.png', 'third.webm'].map((name) => ({
      kind: 'file',
      file: new File(['x'], name, { type: name.endsWith('.png') ? 'image/png' : 'video/webm' }),
      name,
      mimeType: name.endsWith('.png') ? 'image/png' : 'video/webm',
    }));
    testState.uploadMode = 'random';
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = { address: 'music-posting.bso', features: { maxPostGalleryItems: 2 } };
    testState.chooseFilesMock.mockResolvedValue(files);

    await renderPostForm('/music-posting.bso');
    await clickByText(container, 'start_new_thread');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');

    expect(testState.chooseFileMock).not.toHaveBeenCalled();
    const fileLabel = Array.from(table.querySelectorAll('span')).find((span) => span.textContent === 'files_chosen:3');
    expect(fileLabel?.title).toBe('first.png\nsecond.png\nthird.webm');

    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'gallery thread');
    await clickByText(table, 'post');

    const [pendingUploadPost] = usePendingUploadPostStore.getState().pendingUploadPosts;
    expect(pendingUploadPost).toMatchObject({ attachment: files[0], galleryAttachments: files.slice(1) });
    expect(testState.uploadAttachmentMock).not.toHaveBeenCalled();
  });

  it('keeps the files chosen before when more are chosen than the board takes', async () => {
    const file = (name: string) => ({ kind: 'file', file: new File(['x'], name, { type: 'image/png' }), name, mimeType: 'image/png' });
    testState.uploadMode = 'random';
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = { address: 'music-posting.bso', features: { maxPostGalleryItems: 1 } };
    testState.chooseFilesMock.mockResolvedValueOnce([file('kept.png')]).mockResolvedValueOnce([file('a.png'), file('b.png'), file('c.png')]);

    await renderPostForm('/music-posting.bso');
    await clickByText(container, 'start_new_thread');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');
    await clickByText(table, 'choose_file');

    expect(container.textContent).toContain('error: too_many_files_alert:2');
    expect(table.textContent).toContain('kept.png');
    expect(usePostFormDraftsStore.getState().forms['/music-posting.bso']?.draft).toMatchObject({ attachment: { name: 'kept.png' }, galleryAttachments: undefined });
  });

  it('offers one file on a directory route even when the board hosting it takes a gallery', async () => {
    const attachment = { kind: 'file', file: new File(['x'], 'only.png', { type: 'image/png' }), name: 'only.png', mimeType: 'image/png' };
    testState.uploadMode = 'random';
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = { address: 'music-posting.bso', features: { maxPostGalleryItems: 2 } };
    testState.chooseFileMock.mockResolvedValue(attachment);

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    await clickByText(container.querySelector('table') as HTMLTableElement, 'choose_file');

    expect(testState.chooseFileMock).toHaveBeenCalledTimes(1);
    expect(testState.chooseFilesMock).not.toHaveBeenCalled();
  });

  it('refuses a kept gallery on a board that takes fewer files, and posts it on one that takes them', async () => {
    // jsdom never loads images, so the kept link's image loads as soon as it gets a source.
    class LoadingImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', LoadingImage);
    const link = 'https://forgeimg.net/abc/first.png';
    const gallery = [
      { url: 'https://forgeimg.net/abc/second.png', htmlTagName: 'img' as const },
      { url: 'https://forgeimg.net/abc/third.png', htmlTagName: 'img' as const },
    ];
    testState.communities['music-posting.bso'] = { address: 'music-posting.bso', features: {} };
    testState.communities['mod.bso'] = { address: 'mod.bso', features: { maxPostGalleryItems: 2 } };
    // The form keeps the uploaded files after the board it posted to did not take the thread.
    usePostFormDraftsStore.getState().updateDraft('/all', { communityAddress: 'mod.bso', link, gallery });

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');
    const table = container.querySelector('table') as HTMLTableElement;
    await dispatchChange(table.querySelector('select') as HTMLSelectElement, 'music-posting.bso');
    await clickByText(table, 'post');

    expect(container.textContent).toContain('error: too_many_files_alert:1');
    expect(testState.publishPostMock).not.toHaveBeenCalled();

    await dispatchChange(table.querySelector('select') as HTMLSelectElement, 'mod.bso');
    await clickByText(table, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledWith(expect.objectContaining({ link, gallery }), expect.objectContaining({ finish: expect.any(Function) }));
  });

  it('uploads every file of an inline reply and publishes the rest as its gallery', async () => {
    // jsdom never loads images, so this one reports its size as soon as it gets a source.
    class SizedImage {
      naturalWidth = 800;
      naturalHeight = 600;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', SizedImage);
    const files = ['reply.png', 'extra.png'].map((name) => ({ kind: 'file', file: new File(['x'], name, { type: 'image/png' }), name, mimeType: 'image/png' }));
    testState.comments = { 'thread-cid': { postCid: 'thread-cid' } };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = { address: 'music-posting.bso', features: { maxReplyGalleryItems: 1 } };
    testState.chooseFilesMock.mockResolvedValue(files);
    testState.uploadAttachmentMock.mockImplementation(async (media: { name: string }) => ({ url: `https://forgeimg.net/abc/${media.name}`, fileName: media.name }));

    await renderPostForm('/music-posting.bso/thread/thread-cid');
    await clickByText(container, 'post_a_reply');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');
    await clickByText(table, 'post');

    expect(testState.publishReplyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        link: 'https://forgeimg.net/abc/reply.png',
        gallery: [{ url: 'https://forgeimg.net/abc/extra.png', htmlTagName: 'img', width: 800, height: 600 }],
      }),
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  describe('reply gallery files', () => {
    // jsdom never loads images, so this one reports its size as soon as it gets a source.
    class SizedImage {
      naturalWidth = 800;
      naturalHeight = 600;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    const files = ['reply.png', 'extra.png'].map((name) => ({ kind: 'file', file: new File(['x'], name, { type: 'image/png' }), name, mimeType: 'image/png' }));
    const gallery = [{ url: 'https://forgeimg.net/abc/extra.png', htmlTagName: 'img', width: 800, height: 600 }];

    const openReplyWithFiles = async () => {
      vi.stubGlobal('Image', SizedImage);
      testState.comments = { 'thread-cid': { postCid: 'thread-cid' } };
      testState.resolvedCommunityAddress = 'music-posting.bso';
      testState.communities['music-posting.bso'] = { address: 'music-posting.bso', features: { maxReplyGalleryItems: 1 } };
      testState.chooseFilesMock.mockResolvedValue(files);
      await renderPostForm('/music-posting.bso/thread/thread-cid');
      await clickByText(container, 'post_a_reply');
      const table = container.querySelector('table') as HTMLTableElement;
      await clickByText(table, 'choose_file');
      await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'reply body');
      return table;
    };

    it('posts the uploaded files again without uploading them after the board did not take the reply, and not once the link is cleared', async () => {
      testState.uploadAttachmentMock.mockImplementation(async (media: { name: string }) => ({ url: `https://forgeimg.net/abc/${media.name}`, fileName: media.name }));
      const table = await openReplyWithFiles();

      await clickByText(table, 'post');
      await clickByText(table, 'post');

      expect(testState.uploadAttachmentMock).toHaveBeenCalledTimes(2);
      expect(testState.publishReplyMock).toHaveBeenCalledTimes(2);
      expect(testState.publishReplyMock).toHaveBeenLastCalledWith(expect.objectContaining({ gallery }), expect.objectContaining({ finish: expect.any(Function) }));
      expect(table.textContent).toContain('files_chosen:2');

      // The gallery goes only with the link its first file became.
      await dispatchInput(table.querySelector<HTMLInputElement>('input[aria-label="link"]') as HTMLInputElement, '');
      await clickByText(table, 'post');
      expect(testState.publishReplyMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ gallery: undefined }),
        expect.objectContaining({ finish: expect.any(Function) }),
      );
      expect(table.textContent).not.toContain('files_chosen');
    });

    it('keeps the form locked between the uploads of its files', async () => {
      testState.uploadAttachmentMock
        .mockResolvedValueOnce({ url: 'https://forgeimg.net/abc/reply.png', fileName: 'reply.png' })
        .mockReturnValueOnce(new Promise(() => {}));
      const table = await openReplyWithFiles();

      await clickByText(table, 'post');

      expect(testState.uploadAttachmentMock).toHaveBeenCalledTimes(2);
      expect((container.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(true);
    });

    it('drops the chosen files when a link is typed', async () => {
      const table = await openReplyWithFiles();

      await dispatchInput(table.querySelector<HTMLInputElement>('input[aria-label="link"]') as HTMLInputElement, 'https://example.com/page');

      expect(usePostFormDraftsStore.getState().forms['/music-posting.bso/thread/thread-cid']?.draft).toMatchObject({
        attachment: undefined,
        galleryAttachments: undefined,
        gallery: undefined,
      });
      expect(table.textContent).not.toContain('files_chosen');
    });
  });

  it('opens the upload page of a new thread still uploading when its form posts it again', async () => {
    const file = new File(['png'], 'chosen.png', { type: 'image/png' });
    const attachment = { kind: 'file', file, name: 'chosen.png', mimeType: 'image/png' };
    testState.uploadMode = 'random';
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.chooseFileMock.mockResolvedValue(attachment);
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');
    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'uploaded body');
    await clickByText(table, 'post');
    const [pendingUploadPost] = usePendingUploadPostStore.getState().pendingUploadPosts;

    expect(testState.confirmPostingAnonymityMock).toHaveBeenCalledTimes(1);

    // The author goes back to the board while it uploads and posts the same draft again.
    await clickByText(container, 'start_new_thread');
    await clickByText(container.querySelector('table') as HTMLTableElement, 'post');

    // Already confirmed when it was sent; asking again would offer a cancel that cannot stop the upload.
    expect(testState.confirmPostingAnonymityMock).toHaveBeenCalledTimes(1);
    expect(usePendingUploadPostStore.getState().pendingUploadPosts).toEqual([pendingUploadPost]);
    expect(testState.analyticsMock).not.toHaveBeenCalled();
    expect(testState.navigateMock).toHaveBeenLastCalledWith('/pending/upload', {
      flushSync: true,
      state: { boardPath: 'mu', pendingPost: pendingUploadPost?.post, pendingUploadId: pendingUploadPost?.id },
    });
  });

  it('attaches a file dropped on the form, then hands it to the pending post once the post is submitted', async () => {
    const file = new File(['png'], 'dropped.png', { type: 'image/png' });
    testState.uploadMode = 'random';
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: [file], dropEffect: 'none' } });
    await act(async () => {
      textarea.dispatchEvent(drop);
    });

    expect(drop.defaultPrevented).toBe(true);
    expect(table.textContent).toContain('dropped.png');
    expect(testState.chooseFileMock).not.toHaveBeenCalled();

    await dispatchInput(textarea, 'dropped body');
    await clickByText(table, 'post');

    expect(usePendingUploadPostStore.getState().pendingUploadPosts[0]?.attachment).toEqual({ kind: 'file', file, name: 'dropped.png', mimeType: 'image/png' });
    expect(testState.uploadAttachmentMock).not.toHaveBeenCalled();
  });

  it('reports a dropped file of an unsupported type until a supported one is attached', async () => {
    testState.uploadMode = 'random';
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const dropFile = async (file: File) => {
      const drop = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: [file], dropEffect: 'none' } });
      await act(async () => {
        textarea.dispatchEvent(drop);
      });
    };

    await dropFile(new File(['pdf'], 'notes.pdf', { type: 'application/pdf' }));
    expect(table.querySelector('tfoot')?.textContent).toContain('error: unsupported_file_type_alert');
    expect(table.textContent).not.toContain('notes.pdf');

    await dropFile(new File(['png'], 'dropped.png', { type: 'image/png' }));
    expect(table.textContent).not.toContain('unsupported_file_type_alert');
    expect(table.textContent).toContain('dropped.png');
  });

  it('attaches a file pasted into the comment field instead of pasting its name', async () => {
    const file = new File(['png'], 'pasted.png', { type: 'image/png' });
    testState.uploadMode = 'random';
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { files: [file], getData: () => 'pasted.png' } });
    await act(async () => {
      textarea.dispatchEvent(paste);
    });

    expect(paste.defaultPrevented).toBe(true);
    expect(table.textContent).toContain('pasted.png');
    expect(testState.chooseFileMock).not.toHaveBeenCalled();
  });

  it('clears a visible link field when a file is attached, and a typed link replaces the file', async () => {
    const file = new File(['png'], 'chosen.png', { type: 'image/png' });
    testState.uploadMode = 'random';
    testState.showLinkField = true;
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.chooseFileMock.mockResolvedValue({ kind: 'file', file, name: 'chosen.png', mimeType: 'image/png' });

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    // /mu has no media-only link rule, so the field is labelled as a plain link.
    const linkInput = table.querySelector<HTMLInputElement>('input[aria-label="link"]') as HTMLInputElement;
    await dispatchInput(linkInput, 'https://example.com/typed.png');
    await clickByText(table, 'choose_file');

    expect(linkInput.disabled).toBe(false);
    expect(linkInput.value).toBe('');
    expect(testState.setPublishPostOptionsMock).toHaveBeenLastCalledWith({ link: '' });

    // After a failed upload the revealed field must still work as the fallback.
    await dispatchInput(linkInput, 'https://example.com/fallback.png');
    expect(table.textContent).not.toContain('chosen.png');

    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'fallback body');
    await clickByText(table, 'post');
    expect(testState.uploadAttachmentMock).not.toHaveBeenCalled();
    expect(testState.publishedPostOptions?.link).toBe('https://example.com/fallback.png');
  });

  it('replaces the attached file when another one is chosen', async () => {
    const first = { kind: 'file', file: new File(['png'], 'chosen.png', { type: 'image/png' }), name: 'chosen.png', mimeType: 'image/png' };
    const second = { kind: 'file', file: new File(['gif'], 'second.gif', { type: 'image/gif' }), name: 'second.gif', mimeType: 'image/gif' };
    testState.uploadMode = 'random';
    testState.chooseFileMock.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');
    await clickByText(table, 'choose_file');

    expect(table.textContent).toContain('second.gif');
    expect(table.textContent).not.toContain('chosen.png');
    expect(table.querySelector('button[aria-label="remove"]')).toBeNull();

    await clickByText(table, 'post');
    expect(usePendingUploadPostStore.getState().pendingUploadPosts[0]?.attachment).toBe(second);
  });

  it('keeps the attachment and does not publish a reply when its upload fails', async () => {
    const file = new File(['png'], 'chosen.png', { type: 'image/png' });
    const attachment = { kind: 'file', file, name: 'chosen.png', mimeType: 'image/png' };
    testState.uploadMode = 'random';
    testState.comments = { 'thread-cid': { postCid: 'thread-cid' } };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.chooseFileMock.mockResolvedValue(attachment);
    testState.uploadAttachmentMock.mockResolvedValue(null);

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');
    await clickByText(table, 'post');

    expect(testState.uploadAttachmentMock).toHaveBeenCalledTimes(1);
    expect(testState.publishReplyMock).not.toHaveBeenCalled();
    expect(table.textContent).toContain('chosen.png');
  });

  it('does not publish a reply whose upload finishes after the form closed', async () => {
    const file = new File(['png'], 'chosen.png', { type: 'image/png' });
    let finishUpload: (value: { url: string; fileName: string }) => void = () => undefined;
    testState.uploadMode = 'random';
    testState.comments = { 'thread-cid': { postCid: 'thread-cid' } };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.chooseFileMock.mockResolvedValue({ kind: 'file', file, name: 'chosen.png', mimeType: 'image/png' });
    testState.uploadAttachmentMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishUpload = resolve;
        }),
    );

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');
    await clickByText(table, 'post');
    expect(testState.uploadAttachmentMock).toHaveBeenCalledTimes(1);
    // Navigating away unmounts the form while the upload is still running.
    act(() => root.unmount());
    root = createRoot(container);

    testState.setPublishReplyOptionsMock.mockClear();
    await act(async () => {
      finishUpload({ url: 'https://forgeimg.net/abc/late.png', fileName: 'chosen.png' });
    });

    expect(testState.publishReplyMock).not.toHaveBeenCalled();
    expect(testState.setPublishReplyOptionsMock).not.toHaveBeenCalled();
  });

  it('runs the spam blocker check before uploading a reply file, then publishes the reply with the pass', async () => {
    const authorizeForgeUpload = vi.fn(async () => 'file-proof');
    const file = new File(['png'], 'reply.png', { type: 'image/png' });
    const attachment = { kind: 'file', file, name: 'reply.png', mimeType: 'image/png' };
    const challenges = [{ type: 'url/iframe', challenge: 'https://spamblocker.example/api/v1/precheck' }];
    testState.uploadMode = 'random';
    testState.comments = { 'thread-cid': { postCid: 'thread-cid' } };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = { address: 'music-posting.bso', challenges };
    testState.chooseFileMock.mockResolvedValue(attachment);
    testState.precheckMock.mockImplementation(async () => {
      expect(testState.uploadAttachmentMock).not.toHaveBeenCalled();
      return { status: 'passed', authorizeForgeUpload, challengeAnswers: { 0: 'precheck-pass' } };
    });
    testState.uploadAttachmentMock.mockResolvedValue({ url: 'https://forgeimg.net/abc/reply.png', fileName: 'reply.png' });

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');
    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'checked reply');
    await clickByText(table, 'post');

    expect(testState.precheckHookOptions).toEqual({ communityAddress: 'music-posting.bso' });
    expect(testState.precheckMock).toHaveBeenCalledWith({
      challenges,
      publication: expect.objectContaining({ content: 'checked reply', parentCid: 'thread-cid' }),
    });
    expect(testState.uploadAttachmentMock).toHaveBeenCalledWith(attachment, undefined, authorizeForgeUpload);
    expect(testState.publishReplyMock).toHaveBeenCalledWith(
      expect.objectContaining({ link: 'https://forgeimg.net/abc/reply.png', challengeRequest: { challengeAnswers: { 0: 'precheck-pass' } } }),
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('neither uploads nor publishes a reply the spam blocker check stops', async () => {
    const file = new File(['png'], 'reply.png', { type: 'image/png' });
    testState.uploadMode = 'random';
    testState.comments = { 'thread-cid': { postCid: 'thread-cid' } };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.chooseFileMock.mockResolvedValue({ kind: 'file', file, name: 'reply.png', mimeType: 'image/png' });
    testState.precheckMock.mockResolvedValue({ status: 'stopped', message: 'You are blocked from posting' });

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');
    await clickByText(table, 'post');

    expect(testState.uploadAttachmentMock).not.toHaveBeenCalled();
    expect(testState.publishReplyMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain('error: You are blocked from posting');
    expect(table.textContent).toContain('reply.png');
  });

  it('locks the form fields while the attachment uploads', async () => {
    testState.uploadPhase = 'uploading';

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const fieldset = container.querySelector('fieldset') as HTMLFieldSetElement;
    expect(fieldset.disabled).toBe(true);
    expect(fieldset.contains(container.querySelector('textarea'))).toBe(true);
    expect(container.querySelector('textarea')?.matches(':disabled')).toBe(true);
  });

  it('ignores an attachment once uploads are turned off', async () => {
    const file = new File(['png'], 'chosen.png', { type: 'image/png' });
    testState.uploadMode = 'random';
    testState.chooseFileMock.mockResolvedValue({ kind: 'file', file, name: 'chosen.png', mimeType: 'image/png' });
    testState.resolvedCommunityAddress = 'music-posting.bso';
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    await clickByText(container.querySelector('table') as HTMLTableElement, 'choose_file');

    testState.uploadMode = 'none';
    testState.showUploadControls = false;
    act(() => root.unmount());
    root = createRoot(container);
    await renderPostForm('/mu');

    const table = container.querySelector('table') as HTMLTableElement;
    expect(table.textContent).not.toContain('chosen.png');
    expect(Array.from(table.querySelectorAll('button')).some((button) => button.textContent === 'choose_file')).toBe(false);
    expect(table.querySelector<HTMLInputElement>('input[aria-label="link"]')?.disabled).toBe(false);

    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'text only');
    await clickByText(table, 'post');
    expect(testState.uploadAttachmentMock).not.toHaveBeenCalled();
    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
  });

  it('validates the post before uploading the attached file', async () => {
    const file = new File(['FWS'], 'movie.swf', { type: 'application/x-shockwave-flash' });
    testState.uploadMode = 'random';
    testState.chooseFileMock.mockResolvedValue({ kind: 'file', file, name: 'movie.swf', mimeType: 'application/x-shockwave-flash' });

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');
    await clickByText(table, 'post');

    expect(container.textContent).toContain('error: link_not_image_or_video_alert');
    expect(testState.uploadAttachmentMock).not.toHaveBeenCalled();
    expect(testState.publishPostMock).not.toHaveBeenCalled();
  });

  it('shows the link to file field when the setting is on or no upload provider is enabled', async () => {
    testState.uploadMode = 'random';
    testState.showLinkField = true;
    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');
    expect(container.querySelector<HTMLInputElement>('input[aria-label="link_to_file"]')?.closest('tr')?.hidden).toBe(false);

    act(() => root.unmount());
    root = createRoot(container);
    testState.showLinkField = false;
    testState.uploadMode = 'none';
    testState.showUploadControls = false;
    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');
    expect(container.querySelector<HTMLInputElement>('input[aria-label="link_to_file"]')?.closest('tr')?.hidden).toBe(false);
  });

  it('keeps a plain link field visible on boards that accept any link', async () => {
    testState.uploadMode = 'random';
    testState.resolvedCommunityAddress = 'flash-posting.bso';

    await renderPostForm('/f');
    await clickByText(container, 'start_new_thread');

    expect(container.querySelector<HTMLInputElement>('input[aria-label="link"]')?.closest('tr')?.hidden).toBe(false);
  });

  it('shows the pasted file-link filename next to the upload button', async () => {
    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const textInputs = table?.querySelectorAll<HTMLInputElement>('input[type="text"]') || [];
    const linkInput = textInputs[3];

    expect(table?.textContent).toContain('no_file_chosen');

    await dispatchInput(linkInput as HTMLInputElement, 'https://example.com/images/file%20name.jpg?size=large');

    expect(table?.textContent).toContain('file name.jpg');
  });

  it('does not show a pasted non-file path segment next to the upload button', async () => {
    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const textInputs = table?.querySelectorAll<HTMLInputElement>('input[type="text"]') || [];
    const linkInput = textInputs[3];

    await dispatchInput(linkInput as HTMLInputElement, 'https://imgur.com/8EJ2T76');

    expect(table?.textContent).toContain('not_a_file');
    expect(table?.textContent).toContain('no_file_chosen');
    expect(table?.textContent).not.toContain('8EJ2T76');
  });

  it('shows the rules and FAQ prompt at the bottom of the form with a board-specific rules link', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const rows = Array.from(table?.querySelectorAll('tr') || []);
    const fileRowIndex = rows.findIndex((row) => row.querySelector('td')?.textContent === 'file');
    const promptRowIndex = rows.findIndex((row) => row.textContent === 'Please read the Rules and FAQ before posting.');
    const promptRow = rows[promptRowIndex];
    const links = Array.from(promptRow?.querySelectorAll('a') || []);

    expect(fileRowIndex).toBeGreaterThan(-1);
    expect(promptRowIndex).toBeGreaterThan(fileRowIndex);
    expect(promptRowIndex).toBe(rows.length - 1);
    expect(promptRow?.className).toBe('rules');
    expect(promptRow?.querySelector('ul')?.className).toBe('rules');
    expect(links.map((link) => link.textContent)).toEqual(['Rules', 'FAQ']);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/rules#mu', '/faq']);
  });

  it('shows the code tag prompt on /g/ forms', async () => {
    testState.resolvedCommunityAddress = 'technology-posting.bso';
    await renderPostForm('/g');
    await clickByText(container, 'start_new_thread');

    const rulesItems = Array.from(container.querySelectorAll('tr.rules li')).map((item) => item.textContent);
    expect(rulesItems).toEqual(['Please read the Rules and FAQ before posting.', 'You may highlight syntax and preserve whitespace by using [code] tags.']);
  });

  it('shows the code tag prompt on /q/ forms', async () => {
    testState.resolvedCommunityAddress = 'site-feedback.bso';
    await renderPostForm('/q');
    await clickByText(container, 'start_new_thread');

    const rulesItems = Array.from(container.querySelectorAll('tr.rules li')).map((item) => item.textContent);
    expect(rulesItems).toEqual(['Please read the Rules and FAQ before posting.', 'You may highlight syntax and preserve whitespace by using [code] tags.']);
  });

  it('does not show the code tag prompt off code-tag boards', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const rulesItems = Array.from(container.querySelectorAll('tr.rules li')).map((item) => item.textContent);
    expect(rulesItems).toEqual(['Please read the Rules and FAQ before posting.']);
  });

  it('uses the plain rules page link for custom boards without a directory hash', async () => {
    testState.resolvedCommunityAddress = 'custom-board.bso';

    await renderPostForm('/custom-board.bso');
    await clickByText(container, 'start_new_thread');

    const promptRow = Array.from(container.querySelectorAll('tr')).find((row) => row.textContent === 'Please read the Rules and FAQ before posting.');
    const links = Array.from(promptRow?.querySelectorAll('a') || []);

    expect(links.map((link) => link.textContent)).toEqual(['Rules', 'FAQ']);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/rules', '/faq']);
  });

  it('shortens long pasted file-link filenames next to the upload button', async () => {
    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const textInputs = table?.querySelectorAll<HTMLInputElement>('input[type="text"]') || [];
    const linkInput = textInputs[3];
    const longFilename = 'TELEMMGLPICT000378070158_17159651831200_trans_NvBQzQNjv4BqpVlberWd9EgFPZtcLiMQf0Rf_Wk3V23H2268P_XkPxc.jpeg';

    await dispatchInput(linkInput as HTMLInputElement, `https://www.telegraph.co.uk/multimedia/${longFilename}`);

    expect(table?.textContent).toContain('TELEMMGLPICT...P_XkPxc.jpeg');
    expect(table?.textContent).not.toContain(longFilename);
  });

  it('uses the shared loading ellipsis while a post form upload is running', async () => {
    testState.uploadPhase = 'uploading';

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('uploading');
  });

  it('says the host is running automated checks once the file has been sent', async () => {
    testState.uploadPhase = 'checking';

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('running_automated_checks');
  });

  it('redirects to the pending route when a post publish index is already available on mount', async () => {
    testState.postIndex = 7;
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    await flushEffects();

    expect(testState.resetPublishPostOptionsMock).toHaveBeenCalled();
    expect(usePostFormDraftsStore.getState().forms['/mu']).toBeUndefined();
    expect(testState.navigateMock).toHaveBeenCalledWith('/pending/7', { state: { boardPath: 'mu' } });
    expect(usePendingPostNavigationStore.getState().pendingPostNavigationIndex).toBe(7);
  });

  it('navigates as soon as the pending comment is created without waiting for index state', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    const pendingPost = {
      communityAddress: 'music-posting.bso',
      content: 'Thread body',
      index: 7,
    };
    testState.publishPostMock.mockImplementation(() => {
      testState.onPendingPost?.(7, pendingPost);
    });
    const pendingNavigationStates: boolean[] = [];
    const unsubscribe = usePendingPostNavigationStore.subscribe((state) => pendingNavigationStates.push(state.isNavigatingToPendingPost));

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    await dispatchInput(textarea, 'Thread body');
    await clickByText(table, 'post');

    expect(testState.navigateMock).toHaveBeenCalledWith('/pending/7', {
      flushSync: true,
      state: { boardPath: 'mu', pendingPost },
    });
    expect(pendingNavigationStates).toEqual([true]);
    expect(usePendingPostNavigationStore.getState().pendingPostNavigationIndex).toBe(7);
    expect(container.querySelector('table')).toBeNull();
    expect(usePostFormDraftsStore.getState().forms['/mu']).toMatchObject({
      draft: { content: 'Thread body' },
      isOpen: false,
    });
    unsubscribe();
    usePendingPostNavigationStore.getState().clearPendingPostNavigation();
  });

  it('restores the preserved draft with an inline error after duplicate media rejection', async () => {
    const pendingPost = {
      communityAddress: 'music-posting.bso',
      content: 'Thread body',
      index: 7,
      link: 'https://files.catbox.moe/98w833.png',
    };
    testState.publishPostMock.mockImplementation(() => {
      testState.onPendingPost?.(7, pendingPost);
    });

    await renderPostForm('/all');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[3];
    await dispatchChange(table.querySelector('select') as HTMLSelectElement, 'music-posting.bso');
    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'Thread body');
    await dispatchInput(linkInput, 'https://files.catbox.moe/98w833.png');
    await clickByText(table, 'post');

    await act(async () => {
      testState.onDuplicateMediaRejected?.('This media was already posted recently.');
      testState.onAbandonPost?.();
    });

    expect(testState.navigateMock).toHaveBeenLastCalledWith('/all', { flushSync: true, replace: true });
    expect(usePendingPostNavigationStore.getState().pendingPostNavigationIndex).toBeNull();
    expect(usePostFormDraftsStore.getState().forms['/all']).toMatchObject({
      draft: {
        communityAddress: 'music-posting.bso',
        content: 'Thread body',
        link: 'https://files.catbox.moe/98w833.png',
      },
      isOpen: true,
      submissionError: 'error: This media was already posted recently.',
    });

    const restoredTable = container.querySelector('table') as HTMLTableElement;
    expect(restoredTable.querySelector('textarea')?.value).toBe('Thread body');
    expect(restoredTable.querySelectorAll<HTMLInputElement>('input[type="text"]')[3]?.value).toBe('https://files.catbox.moe/98w833.png');
    expect(restoredTable.querySelector('tfoot')?.textContent).toContain('error: This media was already posted recently.');
  });

  it('clears the preserved draft after challenge verification accepts the post', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    const pendingPost = {
      communityAddress: 'music-posting.bso',
      content: 'Thread body',
      index: 7,
    };
    testState.publishPostMock.mockImplementation(() => {
      testState.onPendingPost?.(7, pendingPost);
    });

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'Thread body');
    await clickByText(table, 'post');

    expect(usePostFormDraftsStore.getState().forms['/mu']?.isOpen).toBe(false);
    await act(async () => testState.onPublishAccepted?.());
    expect(usePostFormDraftsStore.getState().forms['/mu']).toBeUndefined();
  });

  it('does not navigate again when the completed index matches the synchronous handoff', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    const pendingPost = {
      communityAddress: 'music-posting.bso',
      content: 'Thread body',
      index: 7,
    };
    testState.publishPostMock.mockImplementation(() => {
      testState.onPendingPost?.(7, pendingPost);
      testState.postIndex = 7;
    });

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'Thread body');
    await clickByText(table, 'post');
    await flushEffects();

    expect(testState.navigateMock).toHaveBeenCalledTimes(1);
    expect(testState.navigateMock).toHaveBeenCalledWith('/pending/7', {
      flushSync: true,
      state: { boardPath: 'mu', pendingPost },
    });
    expect(testState.resetPublishPostOptionsMock).toHaveBeenCalledTimes(1);
    expect(usePostFormDraftsStore.getState().forms['/mu']).toMatchObject({
      draft: { content: 'Thread body' },
      isOpen: false,
    });
  });

  it('clears the optimistic handoff when pending navigation throws', async () => {
    testState.navigateMock.mockImplementation(() => {
      throw new Error('navigation failed');
    });
    const pendingPost = {
      communityAddress: 'music-posting.bso',
      index: 7,
    };

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    expect(() => testState.onPendingPost?.(7, pendingPost)).toThrow('navigation failed');
    expect(usePendingPostNavigationStore.getState()).toMatchObject({
      isNavigatingToPendingPost: false,
      pendingPostNavigationIndex: null,
    });
  });

  it('redirects new posts to the board index when nonoko is used', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.publishPostMock.mockImplementation(() => {
      testState.onPendingPost?.(8, {
        communityAddress: 'music-posting.bso',
        index: 8,
      });
      testState.onPendingPost?.(7, {
        communityAddress: 'music-posting.bso',
        index: 7,
      });
    });

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table');
    const optionsInput = table?.querySelector<HTMLInputElement>('input[aria-label="options"]');
    const subjectInput = table?.querySelector<HTMLInputElement>('input[aria-label="subject"]');

    await dispatchInput(optionsInput as HTMLInputElement, 'nonoko');
    await dispatchInput(subjectInput as HTMLInputElement, 'Thread title');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishPostMock).toHaveBeenCalledTimes(1);
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { flushSync: true, state: { nonokoPendingAccountCommentIndex: 8 } });
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { flushSync: true, state: { nonokoPendingAccountCommentIndex: 7 } });
    expect(testState.navigateMock.mock.calls.some(([path]) => typeof path === 'string' && path.startsWith('/pending/'))).toBe(false);
  });

  it('clears the optimistic handoff when publishing fails after navigation', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.publishPostMock.mockImplementation(() => {
      testState.onPendingPost?.(7, {
        communityAddress: 'music-posting.bso',
        index: 7,
      });
      testState.onPublishError?.(new Error('persistence failed'));
    });

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');

    const table = container.querySelector('table') as HTMLTableElement;
    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'Thread body');
    await clickByText(table, 'post');

    expect(testState.navigateMock).toHaveBeenLastCalledWith('/pending/7', {
      flushSync: true,
      state: {
        boardPath: 'mu',
        pendingPost: {
          communityAddress: 'music-posting.bso',
          index: 7,
        },
      },
    });
    expect(usePendingPostNavigationStore.getState()).toMatchObject({
      isNavigatingToPendingPost: true,
      pendingPostNavigationIndex: null,
    });
  });

  it('does not let a late publish error clear a newer optimistic handoff', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    testState.onPendingPost?.(7, {
      communityAddress: 'music-posting.bso',
      index: 7,
    });
    const oldPublishError = testState.onPublishError;
    usePendingPostNavigationStore.getState().beginPendingPostNavigation(8);

    oldPublishError?.(new Error('late failure'));

    expect(usePendingPostNavigationStore.getState().pendingPostNavigationIndex).toBe(8);
  });

  it('does not let an older publish abandonment clear a newer optimistic handoff', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu');
    await clickByText(container, 'start_new_thread');
    testState.onPendingPost?.(7, {
      communityAddress: 'music-posting.bso',
      index: 7,
    });
    const oldAbandonPost = testState.onAbandonPost;
    usePendingPostNavigationStore.getState().beginPendingPostNavigation(8);
    testState.navigateMock.mockClear();

    oldAbandonPost?.();

    expect(usePendingPostNavigationStore.getState().pendingPostNavigationIndex).toBe(8);
    expect(testState.navigateMock).not.toHaveBeenCalled();
  });

  it('resets the reply form after a completed reply publish', async () => {
    testState.comments = {
      'thread-cid': {
        postCid: 'thread-cid',
      },
    };
    testState.replyIndex = 4;
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');
    await flushEffects();

    expect(testState.resetPublishReplyOptionsMock).toHaveBeenCalledTimes(1);
    expect(container.querySelector('table')).toBeNull();
  });

  it('redirects replies from the inline form to the board index when nonoko is used', async () => {
    testState.comments = {
      'thread-cid': {
        postCid: 'thread-cid',
      },
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.publishReplyMock.mockImplementation(() => {
      testState.replyIndex = 4;
    });

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');

    const table = container.querySelector('table');
    const optionsInput = table?.querySelector<HTMLInputElement>('input[aria-label="options"]');
    const textarea = table?.querySelector<HTMLTextAreaElement>('textarea');

    await dispatchInput(optionsInput as HTMLInputElement, 'nonoko');
    await dispatchInput(textarea as HTMLTextAreaElement, 'Reply body');
    await clickByText(table as HTMLTableElement, 'post');
    await flushEffects();

    expect(testState.publishReplyMock).toHaveBeenCalledTimes(1);
    expect(testState.resetPublishReplyOptionsMock).toHaveBeenCalledTimes(1);
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { state: { nonokoReply: true } });
    expect(container.querySelector('table')).toBeNull();
  });

  // usePublishReply lays the options given to publishReply over the form's publish store entry, which can still
  // hold an earlier reply's link and spoiler or have been reset.
  it("publishes the inline reply's own link and spoiler, not the ones its publish store entry holds or lost", async () => {
    testState.comments = { 'thread-cid': { postCid: 'thread-cid' } };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    const storedEntry = { link: 'https://example.com/earlier-reply.png', spoiler: true };

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');
    const table = container.querySelector('table') as HTMLTableElement;
    await dispatchInput(table.querySelector('textarea') as HTMLTextAreaElement, 'Reply body');
    await clickByText(table, 'post');

    expect(testState.publishReplyMock).toHaveBeenCalledTimes(1);
    expect({ ...storedEntry, ...testState.publishReplyMock.mock.calls[0][0] }).toMatchObject({ link: undefined, spoiler: false });

    // A reset entry holds neither, so what this form shows must still be sent.
    await dispatchInput(table.querySelector<HTMLInputElement>('input[aria-label="link"]') as HTMLInputElement, 'https://example.com/inline.png');
    await act(async () => {
      table.querySelector<HTMLInputElement>('input[type="checkbox"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await clickByText(table, 'post');

    expect(testState.publishReplyMock).toHaveBeenCalledTimes(2);
    expect(testState.publishReplyMock.mock.calls[1][0]).toMatchObject({ link: 'https://example.com/inline.png', spoiler: true });
  });

  it('publishes replies from the open reply form', async () => {
    testState.comments = {
      'thread-cid': {
        postCid: 'thread-cid',
      },
    };
    testState.isOffline = true;
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');

    const table = container.querySelector('table');
    const textarea = table?.querySelector('textarea');
    expect(table).toBeTruthy();
    expect(textarea).toBeTruthy();
    expect(container.textContent).toContain('offline board');

    await clickByText(table as HTMLTableElement, 'post');
    expect(globalThis.alert).not.toHaveBeenCalled();
    expect(container.textContent).toContain('error: empty_comment_alert');

    const textInputs = table?.querySelectorAll<HTMLInputElement>('input[type="text"]') || [];
    const linkInput = textInputs[2];
    expect(linkInput).toBeTruthy();

    await dispatchInput(linkInput as HTMLInputElement, 'not-a-url');
    await clickByText(table as HTMLTableElement, 'post');
    expect(globalThis.alert).not.toHaveBeenCalled();
    expect(container.textContent).toContain('error: invalid_url_alert');

    await dispatchInput(linkInput as HTMLInputElement, '');
    await dispatchInput(textarea as HTMLTextAreaElement, 'Reply body');
    await clickByText(table as HTMLTableElement, 'post');

    expect(testState.publishReplyMock).toHaveBeenCalledTimes(1);
  });

  it('uploads an attached file only when the inline reply is submitted', async () => {
    const file = new File(['png'], 'reply.png', { type: 'image/png' });
    const attachment = { kind: 'file', file, name: 'reply.png', mimeType: 'image/png' };
    testState.comments = { 'thread-cid': { postCid: 'thread-cid' } };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.chooseFileMock.mockResolvedValue(attachment);
    testState.uploadAttachmentMock.mockResolvedValue({ url: 'https://forgeimg.net/abc/reply.png', fileName: 'reply.png' });

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');
    const table = container.querySelector('table') as HTMLTableElement;
    await clickByText(table, 'choose_file');
    expect(testState.uploadAttachmentMock).not.toHaveBeenCalled();

    await clickByText(table, 'post');

    expect(testState.uploadAttachmentMock).toHaveBeenCalledWith(attachment, undefined, undefined);
    expect(testState.publishReplyMock).toHaveBeenCalledWith(
      expect.objectContaining({ link: 'https://forgeimg.net/abc/reply.png' }),
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('does not require an inline reply link when only post links are required', async () => {
    testState.comments = {
      'thread-cid': {
        postCid: 'thread-cid',
      },
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = {
      address: 'music-posting.bso',
      features: { requirePostLink: true },
    };

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;

    await dispatchInput(textarea, 'Reply body');
    await clickByText(table, 'post');

    expect(container.textContent).not.toContain('post_link_required_alert');
    expect(testState.publishReplyMock).toHaveBeenCalledTimes(1);
  });

  it('requires an inline reply link when reply links are required', async () => {
    testState.comments = {
      'thread-cid': {
        postCid: 'thread-cid',
      },
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = {
      address: 'music-posting.bso',
      features: { requireReplyLink: true },
    };

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelector<HTMLInputElement>('input[aria-label="link"]') as HTMLInputElement;

    await dispatchInput(textarea, 'Reply body');
    await clickByText(table, 'post');

    expect(container.textContent).toContain('error: reply_link_required_alert');
    expect(testState.publishReplyMock).not.toHaveBeenCalled();

    await dispatchInput(linkInput, 'https://example.com/reply');
    await clickByText(table, 'post');

    expect(testState.setPublishReplyOptionsMock).toHaveBeenCalledWith({ link: 'https://example.com/reply' });
    expect(testState.publishReplyMock).toHaveBeenCalledTimes(1);
    expect(testState.publishReplyMock).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Reply body' }),
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });

  it('rejects inline reply links when reply links are disabled', async () => {
    testState.comments = {
      'thread-cid': {
        postCid: 'thread-cid',
      },
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities['music-posting.bso'] = {
      address: 'music-posting.bso',
      features: { noReplyLinks: true },
    };

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelector<HTMLInputElement>('input[aria-label="link"]') as HTMLInputElement;
    expect(linkInput.disabled).toBe(true);

    linkInput.disabled = false;
    await dispatchInput(textarea, 'Reply body');
    await dispatchInput(linkInput, 'https://example.com/reply.png');
    await clickByText(table, 'post');

    expect(container.textContent).toContain('error: reply_links_not_allowed_alert');
    expect(testState.publishReplyMock).not.toHaveBeenCalled();
  });

  it('rejects inline image replies that the browser cannot load', async () => {
    testState.comments = {
      'thread-cid': {
        postCid: 'thread-cid',
      },
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[2];
    const publishButton = Array.from(table.querySelectorAll('button')).find((button) => button.textContent === 'post') as HTMLButtonElement;

    await dispatchInput(textarea, 'Reply body');
    await dispatchInput(linkInput, 'https://example.com/blocked-reply.jpg');
    testState.mediaLinkLoadMock.mockResolvedValueOnce(false);
    await clickByText(table, 'post');

    const mediaLoadError = Array.from(container.querySelectorAll('div')).find((element) => element.textContent === 'error: image_cannot_be_embedded:example.com.');
    expect(mediaLoadError?.className).toContain('formError');
    expect(mediaLoadError?.closest('tfoot')).toBeTruthy();
    expect(publishButton.disabled).toBe(false);
    expect(testState.publishReplyMock).not.toHaveBeenCalled();
  });

  it('publishes known twimg query-format reply links with a path extension without editing the field', async () => {
    const twimgLink = 'https://pbs.twimg.com/media/HJxnhNKWMAAhqFU?format=jpg&name=medium';
    const publishLink = 'https://pbs.twimg.com/media/HJxnhNKWMAAhqFU.jpg';

    testState.comments = {
      'thread-cid': {
        postCid: 'thread-cid',
      },
    };
    testState.resolvedCommunityAddress = 'music-posting.bso';

    await renderPostForm('/mu/thread/thread-cid');
    await clickByText(container, 'post_a_reply');

    const table = container.querySelector('table') as HTMLTableElement;
    const textarea = table.querySelector('textarea') as HTMLTextAreaElement;
    const linkInput = table.querySelectorAll<HTMLInputElement>('input[type="text"]')[2];

    await dispatchInput(textarea, 'Twimg reply');
    await dispatchInput(linkInput, twimgLink);
    await clickByText(table, 'post');

    expect(linkInput.value).toBe(twimgLink);
    expect(testState.publishReplyMock).toHaveBeenCalledTimes(1);
    expect(testState.publishReplyMock).toHaveBeenCalledWith(
      {
        challengeRequest: undefined,
        content: 'Twimg reply',
        displayName: 'Alice',
        flairs: undefined,
        link: publishLink,
        spoiler: false,
      },
      expect.objectContaining({ finish: expect.any(Function) }),
    );
  });
});

describe('LinkTypePreviewer', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('describes gif previews and invalid links for the post form link helper', async () => {
    testState.gifFrameStatus = 'ready';
    await act(async () => {
      root.render(createElement(LinkTypePreviewer, { link: 'https://example.com/file.gif' }));
    });
    expect(container.textContent).toBe('file: animated_gif (loading)');
    await act(async () => {
      container.querySelector('img')?.dispatchEvent(new Event('load'));
    });
    expect(container.textContent).toBe('file: animated_gif');

    await act(async () => {
      root.render(createElement(LinkTypePreviewer, { link: 'https://example.com/file.mp4' }));
    });
    expect(container.textContent).toBe('file: video');

    await act(async () => {
      root.render(createElement(LinkTypePreviewer, { link: 'not-a-url' }));
    });
    expect(container.textContent).toBe('invalid_url');
  });

  it('reports direct media that the browser cannot load', async () => {
    await act(async () => {
      root.render(createElement(LinkTypePreviewer, { link: 'https://example.com/blocked.jpg' }));
    });
    await act(async () => {
      container.querySelector('img')?.dispatchEvent(new Event('error'));
    });

    expect(container.textContent).toBe('failed');
    expect(container.querySelector('[role="alert"]')?.className).toContain('linkTypeError');
  });

  it('shows unsupported file links as not a file on media-only forms', async () => {
    await act(async () => {
      root.render(createElement(LinkTypePreviewer, { link: 'https://example.com/file.mp3', requireFile: true }));
    });
    expect(container.textContent).toBe('not_a_file');
    expect(container.querySelector('span')?.className).toContain('linkTypeError');

    await act(async () => {
      root.render(createElement(LinkTypePreviewer, { link: 'https://www.youtube.com/watch?v=abc123', requireFile: true }));
    });
    expect(container.textContent).toBe('not_a_file');

    await act(async () => {
      root.render(createElement(LinkTypePreviewer, { link: 'https://example.com/page', requireFile: true }));
    });
    expect(container.textContent).toBe('not_a_file');
  });
});
