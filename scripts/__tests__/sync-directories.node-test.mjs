import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import stripJsonComments from 'strip-json-comments';

const root = path.resolve(import.meta.dirname, '../..');
const bundledPath = path.join(root, 'src/data/5chan-directory-criteria.jsonc');

const invalidManifests = {
  'a contest the voting library rejects': () => ({ defaults: {}, contests: [{}] }),
  'a contest that names no directory': (manifest) => ({ ...manifest, contests: [{ ...manifest.contests[0], contestId: 'random-board-vote' }] }),
  'two contests for one directory': ({ contests: [first], ...manifest }) => ({
    ...manifest,
    contests: [first, { ...first, contestId: first.contestId.replace(/\d+$/, '99') }],
  }),
};

// Only the manifest: the folder of directory lists is missing from the checkout, so the script leaves those alone.
const syncManifest = async (change, check) => {
  const bundled = await fs.readFile(bundledPath, 'utf8');
  const published = JSON.stringify(change(JSON.parse(stripJsonComments(bundled))));
  const checkout = await fs.mkdtemp(path.join(os.tmpdir(), '5chan-lists-'));
  try {
    await fs.writeFile(path.join(checkout, '5chan-directory-criteria.jsonc'), published);
    const { stderr } = await promisify(execFile)(process.execPath, [path.join(root, 'scripts/sync-directories.js')], {
      env: { ...process.env, DIRECTORIES_SOURCE_PATH: path.join(checkout, '5chan-directories') },
    });
    check({ bundled, published, synced: await fs.readFile(bundledPath, 'utf8'), stderr });
  } finally {
    await fs.writeFile(bundledPath, bundled);
    await fs.rm(checkout, { recursive: true, force: true });
  }
};

test('bundles a changed vote manifest that the app can use', () =>
  syncManifest(
    ({ contests, ...manifest }) => ({ ...manifest, contests: contests.slice(0, 2) }),
    ({ bundled, published, synced }) => {
      assert.notEqual(published, bundled);
      assert.equal(synced, published);
    },
  ));

for (const [name, change] of Object.entries(invalidManifests)) {
  test(`keeps the bundled vote manifest when the published one has ${name}`, () =>
    syncManifest(change, ({ bundled, synced, stderr }) => {
      assert.equal(synced, bundled);
      assert.match(stderr, /Could not mirror vote criteria/);
    }));
}
