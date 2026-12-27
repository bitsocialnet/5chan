import { currentAppVersion } from '../../lib/app-version';
import { reportLog } from '../../lib/bug-report';

export const inbox = '12D3KooWHo9wtWYuBxkv4sMPwVgGSQz9zL1gEJLNPL1BK5Sbxx8X';

// Only include the kind of page. Even a route without its query can disclose
// a board, search term, post, wallet or private settings.
const pageKind = (path: string) => {
  if (path === '/') return 'Home';
  if (/\/settings(?:\/|$)/.test(path)) return 'Settings';
  if (path.includes('/thread/')) return 'Thread';
  if (path.endsWith('/catalog')) return 'Catalog';
  if (path.startsWith('/search')) return 'Search';
  return 'Board / other';
};

export const getDetails = (path: string) => {
  const agent = navigator.userAgent;
  const browser = /(?:Edg|Firefox|FxiOS|Electron)\/\d+\b/.exec(agent) ?? /(?:Chrome|CriOS)\/\d+\b/.exec(agent) ?? /Version\/\d+\b(?=.*Safari)/.exec(agent);
  const os = /Android/.test(agent)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(agent)
      ? 'iOS'
      : /Windows/.test(agent)
        ? 'Windows'
        : /Macintosh/.test(agent)
          ? 'macOS'
          : /Linux/.test(agent)
            ? 'Linux'
            : 'Other';
  const commit = import.meta.env.VITE_COMMIT_REF;
  return {
    Version: '5chan v' + currentAppVersion + (/^[a-f0-9]{7,64}$/i.test(commit) ? '#' + commit.slice(0, 7) : ''),
    Page: pageKind(path),
    Browser: browser?.[0].replace('Version/', 'Safari/').replace('Edg/', 'Edge/') ?? 'Other',
    OS: os,
    Layout: innerWidth < 640 ? 'Small' : innerWidth < 1024 ? 'Medium' : 'Large',
    Network: navigator.onLine ? 'Online' : 'Offline',
    'Error log': reportLog(),
  };
};

// Match the public report format used by the community and moderator mirror.
// A public inbox can never be a safe destination for raw console output.
// Account exports can be a bare base64 key, with or without padding.
// Check the user's text without accessing any account or signing key.
const bareKey = /(?:^|[^a-zA-Z0-9+/])[a-zA-Z0-9+/]{43}=?(?![a-zA-Z0-9+/])/;
const credentials =
  /(?:-----BEGIN [^\n]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_)[a-z0-9_]{15,}|\bBearer\s+\S+|(?:private[_ -]?key|password|access[_ -]?token|seed phrase)["']?\s*[:=]\s*\S+|:\/\/[^/\s]+:[^/\s]+@|\b0x[a-f0-9]{64}\b)/i;
const unsafe = /(?![\t\n])\p{Cc}|[\u202a-\u202e\u2066-\u2069]/u;

export const makeReport = (message: string, details: ReturnType<typeof getDetails>, screenshots: string[] = []) => {
  const text = message.trim();
  if (!text || text.length > 3000 || bareKey.test(text) || credentials.test(text) || unsafe.test(text)) return;
  const summary = text
    .replace(/\s+/gu, ' ')
    .slice(0, 100)
    .replace(/[\ud800-\udbff]$/, '')
    .trim();
  const environment = Object.entries(details)
    .map(([name, value]) => '- ' + name + ': ' + value)
    .join('\n');
  const sections = ['## What happened\n' + text, '## Environment\n' + environment];
  if (screenshots.length) sections.push('## Screenshots\n' + screenshots.join('\n'));
  const content = sections.join('\n\n');
  if (content.length > 6000 || credentials.test(content) || unsafe.test(content)) return;
  return { title: '[5chan] ' + (summary.length >= 3 ? summary : 'Bug report'), content };
};
