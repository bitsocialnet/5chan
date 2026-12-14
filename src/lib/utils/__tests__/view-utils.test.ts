import { describe, expect, it } from 'vitest';
import {
  isAllView,
  isArchiveView,
  isBoardView,
  isCatalogView,
  isHomeView,
  isModQueueView,
  isModView,
  isNotFoundView,
  isPendingPostView,
  isPostPageView,
  isSettingsView,
  isSearchView,
  isSubscriptionsView,
} from '../view-utils';

describe('view-utils', () => {
  it('classifies aggregate routes and special app views', () => {
    expect(isAllView('/all')).toBe(true);
    expect(isHomeView('/')).toBe(true);
    expect(isModView('/mod/queue')).toBe(true);
    expect(isModQueueView('/music.bso/mod/queue')).toBe(true);
    expect(isSubscriptionsView('/subs/catalog/settings', {})).toBe(true);
    expect(isPendingPostView('/pending/42/settings', { accountCommentIndex: '42' })).toBe(true);
    expect(isNotFoundView('/faq', {})).toBe(false);
    expect(isNotFoundView('/pass', {})).toBe(false);
    expect(isNotFoundView('/pass/auth', {})).toBe(false);
    expect(isNotFoundView('/rules', {})).toBe(false);
    expect(isNotFoundView('/blotter', {})).toBe(false);
    expect(isNotFoundView('/settings/raw-data', {})).toBe(false);
    expect(isNotFoundView('/not-allowed', {})).toBe(false);
    expect(isNotFoundView('/not-found', {})).toBe(true);
    expect(isSearchView('/search/directory/settings')).toBe(true);
    expect(isNotFoundView('/search', {})).toBe(false);
    expect(isNotFoundView('/search/directory/settings', {})).toBe(false);
    expect(isNotFoundView('/faq/missing', {})).toBe(true);
  });

  it.each(['/mod', '/mod/settings', '/mod/catalog', '/mod/catalog/settings', '/mod/queue', '/mod/queue/settings', '/mod/'])(
    'keeps canonical mod route %s out of the not-found view',
    (pathname) => {
      expect(isNotFoundView(pathname, {})).toBe(false);
    },
  );

  it('keeps invalid mod routes in the not-found view', () => {
    expect(isNotFoundView('/mod/asdf', {})).toBe(true);
    expect(isNotFoundView('/mod/modqueue', {})).toBe(true);
  });

  it('detects board, catalog, post, and settings routes using board params', () => {
    const params = {
      boardIdentifier: 'music.bso',
      commentCid: 'cid-123',
      accountCommentIndex: '42',
    };

    expect(isBoardView('/music.bso', params)).toBe(true);
    expect(isBoardView('/all', params)).toBe(false);
    expect(isCatalogView('/music.bso/catalog', params)).toBe(true);
    expect(isPostPageView('/music.bso/thread/cid-123', params)).toBe(true);
    expect(isSettingsView('/music.bso/thread/cid-123/settings', params)).toBe(true);
    expect(isAllView('/all/thread/cid-123')).toBe(true);
    expect(isPostPageView('/thread/cid-123', { commentCid: 'cid-123' })).toBe(true);
    expect(isSettingsView('/thread/cid-123/settings', { commentCid: 'cid-123' })).toBe(true);
    expect(isAllView('/thread/cid-123')).toBe(false);
    expect(isNotFoundView('/thread/cid-123', { commentCid: 'cid-123' })).toBe(false);
  });

  it('supports emoji board identifiers and marks unknown routes as not found', () => {
    const params = {
      boardIdentifier: 'emoji-🎵.bso',
      commentCid: 'cid-123',
    };

    expect(isBoardView('/emoji-%F0%9F%8E%B5.bso', params)).toBe(true);
    expect(isCatalogView('/emoji-%F0%9F%8E%B5.bso/catalog/settings', params)).toBe(true);
    expect(isPostPageView('/emoji-%F0%9F%8E%B5.bso/thread/cid-123', params)).toBe(true);
    expect(isNotFoundView('/definitely-not-a-route', params)).toBe(true);
    expect(isNotFoundView('/emoji-%F0%9F%8E%B5.bso/thread/cid-123', params)).toBe(false);
    expect(isArchiveView('/music.bso/archive', { boardIdentifier: 'music.bso' })).toBe(true);
    expect(isArchiveView('/music.bso/archive/settings', { boardIdentifier: 'music.bso' })).toBe(true);
    expect(isBoardView('/music.bso/archive', { boardIdentifier: 'music.bso' })).toBe(false);
    expect(isNotFoundView('/music.bso/archive', { boardIdentifier: 'music.bso' })).toBe(false);
    expect(isNotFoundView('/music.bso/archive/settings/', { boardIdentifier: 'music.bso' })).toBe(false);
  });

  it.each(['/faq/', '/pass/', '/pass/auth/', '/rules/', '/blotter/', '/settings/raw-data/', '/not-allowed/', '/subs/', '/subs/catalog/settings/'])(
    'normalizes the valid trailing-slash route %s',
    (pathname) => {
      expect(isNotFoundView(pathname, {})).toBe(false);
    },
  );
});
