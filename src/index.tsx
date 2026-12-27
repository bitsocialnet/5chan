import './polyfills.js';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter as Router, parsePath } from 'react-router-dom';
import './lib/init-translations';
// Capture sanitized error categories even before a visitor opens the lazy report form.
import './lib/bug-report';
import './index.css';
import './themes.css';
import AppUpdateRegistration from './components/app-update-registration';
import { ImportError } from './components/import-error-boundary';
import WebAnalytics from './components/web-analytics';
import { App as CapacitorApp } from '@capacitor/app';
import { configureP2PBrowserPkcOptions } from './lib/p2p-browser-config';
import { canonicalizeNestedHashRoute } from './lib/utils/hash-route-utils';
import { isImportFailure, markImportFailures, recordFailedDownloads } from './lib/import-failures';
import { loadRouteModules } from './route-modules';

const e2eStartHash = import.meta.env.VITE_E2E_START_HASH?.trim();
const requestedE2EHarness =
  (import.meta.env.DEV || import.meta.env.MODE === 'profiling') && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('e2e') : null;

if (typeof window !== 'undefined') {
  const canonicalHash = canonicalizeNestedHashRoute(window.location.hash);
  if (canonicalHash !== window.location.hash) {
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${canonicalHash}`);
  }
}

if (typeof window !== 'undefined' && e2eStartHash && window.location.hash.length === 0) {
  window.location.hash = e2eStartHash.startsWith('#') ? e2eStartHash : `#${e2eStartHash}`;
}

configureP2PBrowserPkcOptions();
recordFailedDownloads();

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
const renderApp = (tree: React.ReactNode) => {
  root.render(
    (import.meta.env.DEV || import.meta.env.MODE === 'profiling') && window.__REACT_PERF__ ? (
      <React.Profiler id='app' onRender={window.__REACT_PERF__.onProfilerRender}>
        {tree}
      </React.Profiler>
    ) : (
      tree
    ),
  );
};

const importApp = markImportFailures(() => import('./app'));

const renderRoot = async () => {
  let e2eHarness: React.ComponentType | null = null;

  if (requestedE2EHarness === 'thread-auto-update') {
    e2eHarness = (await import('./e2e/thread-auto-update-harness')).default;
  } else if (requestedE2EHarness === 'pretext-benchmark') {
    e2eHarness = (await import('./e2e/pretext-benchmark-harness')).default;
  }

  if (e2eHarness) {
    renderApp(<React.StrictMode>{React.createElement(e2eHarness)}</React.StrictMode>);
    return;
  }

  // index.html preloads the board routes with the app on the routes that may render them, marking each
  // link (ROUTE_PRELOAD_SCRIPT in scripts/vite-app-preload.mjs); see app-with-board-routes.ts. When the
  // board routes fail to download, the app still mounts and reports it on the route instead of leaving
  // the static frame up.
  const { default: App } = await (document.querySelector('link[data-fivechan-route-preload]') ? import('./app-with-board-routes').catch(() => importApp()) : importApp());
  // index.html already started downloading the route's code-split modules; the first render waits for
  // them so it does not suspend. A failed chunk surfaces when the route renders.
  const routeModules = loadRouteModules(parsePath(window.location.hash.slice(1)).pathname || '/').catch((error) => console.error(error));
  await routeModules;

  renderApp(
    <React.StrictMode>
      <Router useTransitions={false}>
        <AppUpdateRegistration />
        <App />
        <WebAnalytics />
      </Router>
    </React.StrictMode>,
  );
};

// When the app itself fails to download, nothing would replace the static frame or run it, so a reload
// takes its place. Other errors reach the console as before.
void renderRoot().catch((error: unknown) => {
  if (!isImportFailure(error)) throw error;
  renderApp(<ImportError />);
});

// add back button in android app
CapacitorApp.addListener('backButton', ({ canGoBack }) => {
  if (canGoBack) {
    window.history.back();
  } else {
    CapacitorApp.exitApp();
  }
});
