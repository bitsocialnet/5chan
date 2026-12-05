import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStableCommunity, useCommunityField } from '../use-stable-community';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  communities: {} as Record<string, unknown>,
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities', () => ({
  default: (selector: (state: { communities: typeof testState.communities }) => unknown) =>
    selector({
      communities: testState.communities,
    }),
}));

let latestValue: unknown;
let container: HTMLDivElement;
let root: Root;
let renderCount = 0;

const HookHarness = ({ useValue }: { useValue: () => unknown }) => {
  latestValue = useValue();
  return null;
};

const renderHookValue = (useValue: () => unknown) => {
  act(() => {
    root.render(createElement(HookHarness, { key: renderCount++, useValue }));
  });

  return latestValue;
};

describe('use-stable-community', () => {
  beforeEach(() => {
    latestValue = undefined;
    renderCount = 0;
    testState.communities = {};

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('resolves the exact name from a record stored by public key', () => {
    testState.communities = {
      '12D3KooWInternational': {
        address: 'international-sfw.bso',
        roles: {
          'plebeius.bso': { role: 'owner' },
        },
        title: '/int/ - International',
      },
    };

    expect(renderHookValue(() => useCommunityField('international-sfw.bso', (community) => community?.roles))).toEqual({
      'plebeius.bso': { role: 'owner' },
    });

    expect(renderHookValue(() => useStableCommunity('international-sfw.eth'))).toBeUndefined();
    expect(renderHookValue(() => useStableCommunity('international-sfw.bso'))).toMatchObject({
      address: 'international-sfw.bso',
      title: '/int/ - International',
    });
  });

  it('prefers an exact key match when the store contains both suffixes', () => {
    testState.communities = {
      'business.eth': {
        address: 'business.eth',
        title: '/biz/ - Exact',
      },
      'business.bso': {
        address: 'business.bso',
        title: '/biz/ - Alias',
      },
    };

    expect(renderHookValue(() => useCommunityField('business.eth', (community) => community?.title))).toBe('/biz/ - Exact');
  });
});
