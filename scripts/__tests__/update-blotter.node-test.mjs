import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'update-blotter.js');

test('keeps the newest entries that board pages load in step with the full blotter', () => {
  const root = mkdtempSync(path.join(tmpdir(), '5chan-blotter-'));
  try {
    const dataDir = path.join(root, 'src', 'data');
    mkdirSync(path.join(root, 'scripts'));
    mkdirSync(dataDir, { recursive: true });
    copyFileSync(SCRIPT, path.join(root, 'scripts', 'update-blotter.js'));
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ type: 'module', version: '1.0.1' }));
    writeFileSync(path.join(root, 'CHANGELOG.md'), '## [1.0.1](https://example.com) (2026-01-05)\n## [1.0.0](https://example.com) (2026-01-04)\n');
    const old = [4, 3, 2, 1].map((n) => ({ id: `manual-${n}`, timestamp: n, message: `note ${n}`, kind: 'manual' }));
    writeFileSync(path.join(dataDir, '5chan-blotter.json'), JSON.stringify({ entries: old }));

    const run = (...args) => spawnSync(process.execPath, ['scripts/update-blotter.js', ...args], { cwd: root, encoding: 'utf8' });
    const latestPath = path.join(dataDir, '5chan-blotter-latest.json');

    assert.equal(run('release', '--message', 'Something new').status, 0);
    const latest = JSON.parse(readFileSync(latestPath, 'utf8'));
    assert.deepEqual(
      latest.entries.map((entry) => entry.id),
      ['release-1.0.1', 'manual-4', 'manual-3'],
    );
    // 1.0.0 is in the changelog but had nothing worth announcing.
    assert.equal(run('check').status, 0);

    writeFileSync(latestPath, JSON.stringify({ entries: latest.entries.slice(1) }));
    const stale = run('check');
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /5chan-blotter-latest\.json/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
