import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import {
  BANNER_PLACEHOLDER,
  STATIC_SHELL_ATTRIBUTE,
  assembleBoardFrame,
  buildBoardFrames,
  injectStaticShell,
  injectThemeScript,
  inlineStartupStylesheets,
  runRenderScript,
} from '../vite-static-shell.mjs';

const ATTRIBUTE = 'data-fivechan-app-preload';

test('inlines startup stylesheets in place and keeps a disabled link for the runtime helper', () => {
  const html = [
    `<link rel="modulepreload" crossorigin href="./assets/app-A.js" ${ATTRIBUTE}>`,
    `<link rel="preload" as="style" crossorigin href="./assets/app-B.css" ${ATTRIBUTE}>`,
    '<link rel="stylesheet" href="./assets/other.css">',
  ].join('');
  const css = '.a{background:url(../assets/buttons/x.png)}.b{background:url("data:image/png;base64,AA")}.c{background:url(/abs.png)}';
  const output = inlineStartupStylesheets(html, ATTRIBUTE, './', (fileName) => {
    assert.equal(fileName, 'assets/app-B.css');
    return css;
  });
  assert.equal(
    output,
    [
      `<link rel="modulepreload" crossorigin href="./assets/app-A.js" ${ATTRIBUTE}>`,
      '<style>.a{background:url(assets/buttons/x.png)}.b{background:url("data:image/png;base64,AA")}.c{background:url(/abs.png)}</style>',
      `<link rel="stylesheet" crossorigin href="./assets/app-B.css" ${ATTRIBUTE} disabled>`,
      '<link rel="stylesheet" href="./assets/other.css">',
    ].join(''),
  );
  assert.throws(() => inlineStartupStylesheets(html, ATTRIBUTE, './', () => '</style><script>'), /cannot be inlined/);
});

// Inlining puts the theme variables in index.html while lazy stylesheets in assets/ still read them.
// Chromium resolves an unregistered custom property's relative url() against the reading stylesheet
// (the settings modal requested assets/assets/buttons/...); a <url> registration resolves it where
// it is declared.
test('registers every custom property holding a url() as <url> so it resolves where it is declared', async () => {
  const srcDirectory = fileURLToPath(new URL('../../src/', import.meta.url));
  const cssFiles = (await readdir(srcDirectory, { recursive: true })).filter((file) => file.endsWith('.css'));
  const css = (await Promise.all(cssFiles.map((file) => readFile(path.join(srcDirectory, file), 'utf8')))).join('\n');
  const urlProperties = new Set([...css.matchAll(/(--[\w-]+)\s*:[^;{}]*\burl\(/g)].map((match) => match[1]));
  const syntaxes = new Map([...css.matchAll(/@property\s+(--[\w-]+)\s*\{[^}]*\bsyntax:\s*["']([^"']+)["']/g)].map((match) => [match[1], match[2]]));
  assert.ok(urlProperties.has('--settings-modal-show-button-background-image'));
  for (const name of urlProperties) {
    assert.match(syntaxes.get(name) ?? '', /^<url>(\s*\||$)/, `${name} holds a url() but is not registered with @property { syntax: "<url> | ..." }`);
  }
});

// A board frame as the build renders it: code links, a board select, the banner (desktop only), the
// title, the directory winner line and the style select.
const renderBoard = (code, title, winner, { width = 'desktop', nsfw = false } = {}) => ({
  html: [
    `<div class="app"><a href="#/${code}/settings">Settings</a><select><option value="${code}">/${code}/</option></select>`,
    width === 'desktop' ? `<img alt="" src="${BANNER_PLACEHOLDER}">` : '<div class="mobile">[Bottom]</div>',
    `<div class="title">${title}</div><span title="Resolves /${code}/.">Current /${code}/ winner: ${winner}</span>`,
    `<a href="#/${code}">1</a><select><option value="yotsuba">Yotsuba</option><option value="yotsuba-b">Yotsuba B</option><option value="tomorrow">Tomorrow</option></select></div>`,
  ].join(''),
  bodyClass: nsfw ? 'yotsuba' : 'yotsuba-b',
  selects: [code, nsfw ? 'yotsuba' : 'yotsuba-b'],
});

const boardRenders = (code, title, winner, options) => ({
  frames: { desktop: renderBoard(code, title, winner, options), mobile: renderBoard(code, title, winner, { ...options, width: 'mobile' }) },
});

const BOARD_RENDERS = {
  biz: boardRenders('biz', '/biz/ - Business &amp; Finance', 'bizraelis.bso'),
  b: boardRenders('b', '/b/ - Random', 'random-nsfw.bso', { nsfw: true }),
  g: boardRenders('g', '/g/ - Technology', 'technology-posting.bso'),
  // Another shape, like the flash board's table.
  f: { frames: { ...boardRenders('f', '/f/ - Flash', 'flash-posting.bso').frames, desktop: { html: '<table></table>', bodyClass: 'yotsuba', selects: [] } } },
};

test('builds one template per width that rebuilds every board of the common shape', () => {
  const { frames, segments, codes, excluded } = buildBoardFrames(BOARD_RENDERS);
  assert.deepEqual(excluded, ['f']);
  // Only the title and the winner line are stored per board; code links share one pattern.
  assert.deepEqual(codes.biz, ['/biz/ - Business &amp; Finance', 'Current /biz/ winner: bizraelis.bso']);
  assert.ok(frames.desktop.slots.includes('#/\u0000/settings'));
  assert.deepEqual(frames.mobile.selects, ['code', 'theme']);
  assert.equal(frames.desktop.segmentIndexes[0], frames.mobile.segmentIndexes[0]);
  assert.equal(new Set(segments).size, segments.length);
  for (const code of ['biz', 'b', 'g']) {
    for (const width of ['desktop', 'mobile']) assert.equal(assembleBoardFrame(frames[width], segments, code, codes[code]), BOARD_RENDERS[code].frames[width].html);
  }
});

const CATEGORIES = { codes: { biz: 'sfw', b: 'nsfw', g: 'sfw' }, addresses: { 'random-nsfw.bso': 'nsfw', 'bizraelis.bso': 'sfw' } };
const DEFAULT_THEMES = { nsfw: 'yotsuba', sfw: 'yotsuba-b' };
const BANNERS = ['assets/banners/banner-1.jpg', 'assets/banners/banner-2.jpg'];

// What zustand 4's persist middleware saved on every visit before the visitor changed anything. zustand 5
// no longer saves these stores while the build renders.
const SAVED_INTRODUCTION = '{"state":{"showIntroduction":true},"version":0}';
const SAVED_FEED_VIEW = '{"state":{"enableInfiniteScroll":false},"version":0}';
const SAVED_BLOTTER = '{"state":{"isHidden":false},"version":0}';

const buildHtml = () => {
  const { frames, segments, codes } = buildBoardFrames(BOARD_RENDERS);
  return injectStaticShell(injectThemeScript('<!doctype html><html><head></head><body><div id="root"></div></body></html>', CATEGORIES, DEFAULT_THEMES), {
    home: '<div class="app">shell</div>',
    proposalCodes: ['h'],
    boards: { mobileBreakpointWidth: 640, banners: BANNERS, bannerPlaceholder: BANNER_PLACEHOLDER, frames, segments, codes },
    storage: { '5chan-frames': 'saved', 'unrelated-store': '{}' },
  });
};

// A day without a seasonal theme by default: on its days the theme script and the frames behave differently.
const NON_SEASONAL_DATE = '2026-06-15T12:00:00';

const pinDate = (window, date) => {
  const RealDate = window.Date;
  window.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [date]));
    }
  };
};

const load = ({ hash = '', storage = {}, globals = {}, width = 1280, date = NON_SEASONAL_DATE, historyState } = {}) => {
  const dom = new JSDOM(buildHtml(), { url: `https://5chan.test/${hash}`, runScripts: 'outside-only' });
  for (const [key, value] of Object.entries(storage)) dom.window.localStorage.setItem(key, value);
  Object.assign(dom.window, globals);
  Object.defineProperty(dom.window, 'innerWidth', { configurable: true, value: width });
  if (historyState) dom.window.history.replaceState(historyState, '');
  pinDate(dom.window, date);
  // Run the inline scripts in document order, as the parser would, now that storage is seeded.
  for (const script of dom.window.document.querySelectorAll('script:not([type])')) dom.window.eval(script.textContent);
  const root = dom.window.document.getElementById('root');
  return {
    shown: !!root.firstElementChild?.hasAttribute(STATIC_SHELL_ATTRIBUTE),
    bodyClass: dom.window.document.body.className,
    html: root.innerHTML,
    selects: [...root.querySelectorAll('select')].map((select) => select.value),
    banner: dom.window.__FIVECHAN_SHELL_BANNER__,
    banners: [...dom.window.__FIVECHAN_BANNERS__],
  };
};

test('shares the banner paths with React even when the first route has no board frame', () => {
  assert.deepEqual(load().banners, BANNERS);
  assert.deepEqual(load({ hash: '#/biz', storage: { '5chan-interface-language': 'de' } }).banners, BANNERS);
  assert.deepEqual(load({ globals: { isElectron: true } }).banners, BANNERS);
});

test('applies the theme React applies on its first commit', () => {
  assert.equal(load().bodyClass, 'yotsuba');
  assert.equal(load({ hash: '#/rules' }).bodyClass, 'yotsuba');
  for (const hash of ['#/faq', '#/faq/', '#/pass/auth', '#/directory/settings', '#/not-found', '#/subs/unknown', '#/search/unknown'])
    assert.equal(load({ hash }).bodyClass, 'yotsuba', hash);
  // Other paths under a static page's name are board routes to React Router.
  for (const hash of ['#/faq/2', '#/pass/settings', '#/pending', '#/settings']) assert.equal(load({ hash }).bodyClass, 'yotsuba-b', hash);
  assert.equal(load({ hash: '#/biz' }).bodyClass, 'yotsuba-b');
  assert.equal(load({ hash: '#/biz/thread/Qm1' }).bodyClass, 'yotsuba-b');
  assert.equal(load({ hash: '#/b/catalog?sort=active' }).bodyClass, 'yotsuba');
  // Nested fragments: React Router's pathname ends at `#`, and index.tsx moves legacy %23 settings and
  // catalog-search fragments into the query first.
  const savedNsfw = { '5chan-themes': '{"nsfw":"tomorrow","sfw":"yotsuba-b"}' };
  for (const hash of ['#/subs/catalog#s=anime', '#/subs/settings%23subscriptions-settings', '#/subs/catalog%23s=anime', '#/search/settings%23display-settings'])
    assert.equal(load({ hash, storage: savedNsfw }).bodyClass, 'tomorrow', hash);
  assert.equal(load({ hash: '#/b%23x', storage: savedNsfw }).bodyClass, 'yotsuba-b');
  assert.equal(load({ hash: '#/random-nsfw.bso' }).bodyClass, 'yotsuba');
  assert.equal(load({ hash: '#/unknown.bso' }).bodyClass, 'yotsuba-b');
  assert.equal(load({ hash: '#/pending/0', historyState: { usr: { pendingPost: { communityAddress: 'random-nsfw.bso' } } } }).bodyClass, 'yotsuba');
  for (const hash of ['#/all', '#/subs', '#/subs/catalog/settings', '#/mod', '#/mod/queue', '#/search/', '#/search/catalog'])
    assert.equal(load({ hash }).bodyClass, 'yotsuba', hash);
  const themes = '{"nsfw":"tomorrow","sfw":"burichan"}';
  assert.equal(load({ hash: '#/all', storage: { '5chan-themes': themes } }).bodyClass, 'tomorrow');
  assert.equal(load({ hash: '#/biz', storage: { '5chan-themes': themes } }).bodyClass, 'burichan');
  assert.equal(load({ hash: '#/biz', storage: { '5chan-themes': 'not json' } }).bodyClass, 'yotsuba-b');
  // An enabled seasonal theme wins everywhere but the home page and rules, and only on its date. The
  // Halloween theme marks worksafe boards.
  const halloween = { date: '2026-10-31T12:00:00', storage: { 'Special-theme-storage': '{"state":{"isEnabled":true,"event":"halloween-2026"},"version":0}' } };
  assert.equal(load({ ...halloween, hash: '#/biz' }).bodyClass, 'spooky ws');
  assert.equal(load({ ...halloween, hash: '#/b' }).bodyClass, 'spooky');
  assert.equal(load({ ...halloween, hash: '#/all' }).bodyClass, 'spooky');
  assert.equal(load({ ...halloween, hash: '#/' }).bodyClass, 'yotsuba');
  assert.equal(load({ ...halloween, hash: '#/biz', date: '2026-11-01T12:00:00' }).bodyClass, 'spooky ws');
  assert.equal(load({ ...halloween, hash: '#/biz', date: '2026-11-02T12:00:00' }).bodyClass, 'yotsuba-b');
  const christmas = { date: '2026-12-24T12:00:00', storage: { 'Special-theme-storage': '{"state":{"isEnabled":true,"event":"christmas-2026"},"version":0}' } };
  assert.equal(load({ ...christmas, hash: '#/biz' }).bodyClass, 'tomorrow');
  assert.equal(load({ ...christmas, hash: '#/biz', date: '2026-12-26T12:00:00' }).bodyClass, 'tomorrow');
  assert.equal(load({ ...christmas, hash: '#/biz', date: '2026-12-27T12:00:00' }).bodyClass, 'yotsuba-b');
  // Unset, or set in an earlier event, the seasonal theme paints on a board; a multiboard view waits until
  // a board turned it on. Turned off during this event, it stays off.
  for (const storage of [{}, { 'Special-theme-storage': '{"state":{"isEnabled":false,"event":"halloween-2025"},"version":0}' }]) {
    assert.equal(load({ date: '2026-10-31T12:00:00', storage, hash: '#/biz' }).bodyClass, 'spooky ws');
    assert.equal(load({ date: '2026-10-31T12:00:00', storage, hash: '#/all' }).bodyClass, 'yotsuba');
  }
  const optedOut = { date: '2026-10-31T12:00:00', storage: { 'Special-theme-storage': '{"state":{"isEnabled":false,"event":"halloween-2026"},"version":0}' } };
  assert.equal(load({ ...optedOut, hash: '#/biz' }).bodyClass, 'yotsuba-b');
});

test('shows the home frame on a first visit and on a return visit with only preferences the app saved itself', () => {
  assert.equal(load().shown, true);
  assert.equal(load({ hash: '#/' }).shown, true);
  assert.equal(load({ storage: { '5chan-interface-language': 'en' } }).shown, true);
  assert.equal(load({ storage: { 'homepage-introduction': SAVED_INTRODUCTION, 'unrelated-store': '{"changed":true}' } }).shown, true);
  assert.equal(load({ storage: { '5chan-frames': 'saved' } }).shown, true);
});

test('shows a directory board frame for the width, with the board and theme React selects', () => {
  const desktop = load({ hash: '#/biz', storage: { 'feed-view-settings-store': SAVED_FEED_VIEW, 'blotter-visibility': SAVED_BLOTTER } });
  assert.equal(desktop.shown, true);
  assert.match(desktop.html, /href="#\/biz\/settings"/);
  assert.match(desktop.html, /Current \/biz\/ winner: bizraelis.bso/);
  assert.ok(BANNERS.includes(desktop.banner));
  assert.ok(desktop.html.includes(`<img alt="" src="${desktop.banner}">`));
  assert.deepEqual(desktop.selects, ['biz', 'yotsuba-b']);

  const mobile = load({ hash: '#/b', width: 375, storage: { '5chan-themes': '{"nsfw":"tomorrow","sfw":"yotsuba-b"}' } });
  assert.equal(mobile.shown, true);
  assert.match(mobile.html, /\[Bottom\]/);
  assert.deepEqual(mobile.selects, ['b', 'tomorrow']);
});

test('reuses a matching frame after an ordinary retirement but skips a retired proposal slot', () => {
  for (const hash of ['', '#/biz']) {
    const loadWithHistory = (publishedCodes) => load({ hash, storage: { '5chan-directories-cache': JSON.stringify({ communities: [], publishedCodes }) } });
    assert.equal(loadWithHistory(['retired']).shown, true);
    assert.equal(loadWithHistory(undefined).shown, false);
    assert.equal(load({ hash, storage: { '5chan-published-proposal:h': '1' } }).shown, false);
    assert.equal(loadWithHistory(['retired', 'h']).shown, false);
  }
});

test('skips a board frame that names another winner than the saved votes', () => {
  const loadWithVotes = (hash, votedBoards) => load({ hash, storage: { 'voted-boards': JSON.stringify({ state: { votedBoards }, version: 0 }) } }).shown;
  assert.equal(loadWithVotes('#/biz', { biz: [{ address: 'voted.bso' }, { address: 'bizraelis.bso' }] }), false);
  assert.equal(loadWithVotes('#/biz', { biz: [{ address: 'bizraelis.bso' }] }), true);
  assert.equal(loadWithVotes('#/biz', { b: [{ address: 'voted.bso' }] }), true);
  // A winner whose name is part of the published one is still another board.
  assert.equal(loadWithVotes('#/biz', { biz: [{ address: 'raelis.bso' }] }), false);
  // The home frame names no board.
  assert.equal(loadWithVotes('', { biz: [{ address: 'voted.bso' }] }), true);
});

test('shows the published board frame when the saved votes are empty or damaged, as the app then opens that board', () => {
  for (const saved of ['{', 'null', '{"state":null}', '{"state":{"votedBoards":{"biz":[]}}}', '{"state":{"votedBoards":{"biz":"x"}}}']) {
    assert.equal(load({ hash: '#/biz', storage: { 'voted-boards': saved } }).shown, true, saved);
  }
});

test('skips the frame when the first frame would differ', () => {
  const changedIndex = { publishedCodes: [], communities: [{ directoryCode: 'newboard', title: 'New board', address: 'new.bso' }] };
  for (const hash of ['', '#/biz']) {
    assert.equal(load({ hash, storage: { '5chan-directories-cache': JSON.stringify(changedIndex) } }).shown, false);
  }
  assert.equal(load({ storage: { '5chan-interface-language': 'de' } }).shown, false);
  assert.equal(load({ storage: { 'homepage-introduction': '{"state":{"showIntroduction":false},"version":0}' } }).shown, false);
  assert.equal(load({ storage: { '5chan-boards-filter': 'worksafe' } }).shown, false);
  assert.equal(load({ globals: { isElectron: true } }).shown, false);
  assert.equal(load({ globals: { androidBridge: {} } }).shown, false);
  for (const hash of ['#/biz/catalog', '#/biz/', '#/biz?q=1', '#/f', '#/unknown.bso', '#/faq']) assert.equal(load({ hash }).shown, false, hash);
  assert.equal(load({ hash: '#/biz', storage: { 'feed-view-settings-store': '{"state":{"enableInfiniteScroll":true},"version":0}' } }).shown, false);
  assert.equal(load({ hash: '#/biz', storage: { '5chan-boardsbar-directories-visible': '["biz"]' } }).shown, false);
  assert.equal(load({ hash: '#/biz', storage: { '5chan-interface-language': 'de' } }).shown, false);
  assert.equal(load({ hash: '#/biz', date: '2026-12-24T12:00:00' }).shown, false);
  assert.equal(load({ hash: '#/biz', date: '2026-11-01T12:00:00' }).shown, false);
});

test('applies the theme and frame as the parser inserts <body> and #root, before they exist', async () => {
  const dom = new JSDOM(buildHtml(), { url: 'https://5chan.test/#/biz', runScripts: 'outside-only' });
  const { document } = dom.window;
  pinDate(dom.window, NON_SEASONAL_DATE);
  // The scripts run in <head>, before the parser has created <body>.
  document.body.remove();
  for (const script of document.querySelectorAll('script:not([type])')) dom.window.eval(script.textContent);
  const body = document.createElement('body');
  document.documentElement.appendChild(body);
  const root = document.createElement('div');
  root.id = 'root';
  body.appendChild(root);
  // Mutation observers run in the parser's task, before the browser renders a frame.
  await new Promise((resolve) => dom.window.queueMicrotask(resolve));
  assert.equal(body.className, 'yotsuba-b');
  assert.equal(root.firstElementChild?.hasAttribute(STATIC_SHELL_ATTRIBUTE), true);
  assert.match(root.innerHTML, /Current \/biz\/ winner/);
});

test('keeps JSON data from ending its script element early', () => {
  const withTheme = injectThemeScript('<html><head></head><body><div id="root"></div></body></html>', CATEGORIES, DEFAULT_THEMES);
  const html = injectStaticShell(withTheme, { home: '', boards: { codes: { x: ['</script><script>alert(1)</script>', '<!--'] } } });
  const dom = new JSDOM(html);
  const data = JSON.parse(dom.window.document.getElementById('static-shell-data').textContent);
  assert.deepEqual(data.boards.codes.x, ['</script><script>alert(1)</script>', '<!--']);
  assert.throws(() => injectStaticShell(withTheme.replace('<div id="root"></div>', '<div id="root">x</div>'), { home: '', boards: {} }), /no empty/);
  assert.throws(() => injectStaticShell('<html><head></head><body><div id="root"></div></body></html>', { home: '', boards: {} }), /theme script first/);
});

// Stands in for scripts/static-shell/render.mjs: counts its runs, and hangs, fails or prints JSON as the plan says.
const FAKE_RENDER = `
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const plan = JSON.parse(process.argv[2]);
const runs = existsSync(plan.counter) ? Number(readFileSync(plan.counter, 'utf8')) + 1 : 1;
writeFileSync(plan.counter, String(runs));
process.stderr.write('static shell render: run ' + runs + '\\n');
if (plan.mode === 'fail') process.exit(3);
if (plan.mode === 'hang' || (plan.mode === 'hang-once' && runs === 1)) setInterval(() => {}, 1000);
else process.stdout.write(JSON.stringify({ runs }));
`;

const withFakeRender = async (t, mode) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'fivechan-render-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'render.mjs');
  await writeFile(script, FAKE_RENDER);
  const messages = [];
  t.mock.method(process.stderr, 'write', (message) => messages.push(String(message)) > 0);
  return { messages, run: (options) => runRenderScript(script, { mode, counter: path.join(dir, 'runs') }, { cwd: dir, timeoutMs: 500, ...options }) };
};

test('kills a render that never exits and retries it, reporting where it stopped', async (t) => {
  const { messages, run } = await withFakeRender(t, 'hang-once');
  assert.deepEqual(await run(), { runs: 2 });
  assert.match(messages.join(''), /did not finish within 0\.5s \(attempt 1 of 2\)\nstatic shell render: run 1/);
});

test('gives up on a render that keeps hanging', async (t) => {
  const { run } = await withFakeRender(t, 'hang');
  await assert.rejects(run(), (error) => error.killed === true);
});

test('does not retry a render that fails', async (t) => {
  const { messages, run } = await withFakeRender(t, 'fail');
  await assert.rejects(run(), (error) => error.code === 3);
  assert.equal(messages.filter((message) => message.includes('(attempt')).length, 1);
});
