import fs from 'node:fs';
import path from 'node:path';

// The updater can relaunch without showing release notes. Check the same user_version
// as pkc-js before starting its RPC server, which can automatically restart local boards.
export const needsBoardBackup = (dataPath) => {
  const directory = path.join(dataPath, 'communities');
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    return error.code !== 'ENOENT';
  }

  return entries.some((entry) => {
    if (!entry.isFile() || entry.name === '.DS_Store' || /(?:\.lock(?:\.db)?|-journal|-shm|-wal)$/.test(entry.name)) return false;
    try {
      const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
      const db = new DatabaseSync(path.join(directory, entry.name), { readOnly: true });
      try {
        const { user_version: version } = db.prepare('PRAGMA user_version').get();
        return version > 0 && version < 53;
      } finally {
        db.close();
      }
    } catch {
      // An unreadable board may still need migration. Offer a backup before retrying.
      return true;
    }
  });
};
